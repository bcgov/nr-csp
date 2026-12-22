#!/bin/sh
set -eu

# Synthetic local TLS endpoints; this test never connects to Oracle or uses real credentials.
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=localhost \
    -keyout /tmp/server-key.pem -out /tmp/server-certificate.pem >/tmp/certificate-generation.log 2>&1
openssl s_server -accept 18443 -cert /tmp/server-certificate.pem \
    -key /tmp/server-key.pem -www -quiet >/tmp/server.log 2>&1 &
server_process_id=$!
# Sends its certificate, then fails every handshake because the client has no certificate.
openssl s_server -accept 18444 -cert /tmp/server-certificate.pem -tls1_2 -Verify 1 \
    -key /tmp/server-key.pem -www -quiet >/tmp/rejecting-server.log 2>&1 &
rejecting_server_process_id=$!
trap 'kill "$server_process_id" "$rejecting_server_process_id" 2>/dev/null || true' EXIT HUP INT TERM

for server_port in 18443 18444; do
    server_ready=false
    for attempt_number in 1 2 3 4 5 6 7 8 9 10; do
        if openssl s_client -connect "127.0.0.1:$server_port" </dev/null 2>/dev/null \
            | grep -q 'BEGIN CERTIFICATE'; then
            server_ready=true
            break
        fi
        sleep 0.2
    done
    [ "$server_ready" = true ] || { echo "Synthetic TLS server $server_port did not start"; exit 1; }
done

export ORACLEDB_HOST=127.0.0.1 ORACLEDB_PORT=18443 ORACLEDB_SECRET=local-audit-fixture
/app/initialize-oracle-truststore.sh >/tmp/first-import.log 2>&1
keytool -exportcert -alias "$ORACLEDB_HOST" -keystore /cert/jssecacerts \
    -storepass:env ORACLEDB_SECRET -file /tmp/imported.der >/tmp/export.log 2>&1
openssl x509 -in /tmp/server-certificate.pem -outform DER -out /tmp/expected.der
cmp /tmp/imported.der /tmp/expected.der
echo 'PASS: fetched certificate is imported into a readable truststore'

/app/initialize-oracle-truststore.sh >/tmp/repeated-import.log 2>&1
keytool -exportcert -alias "$ORACLEDB_HOST" -keystore /cert/jssecacerts \
    -storepass:env ORACLEDB_SECRET -file /tmp/repeated.der >/tmp/repeated-export.log 2>&1
cmp /tmp/repeated.der /tmp/expected.der
echo 'PASS: repeated initialization succeeds without duplicate aliases'

if openssl s_client -connect 127.0.0.1:18444 </dev/null >/dev/null 2>&1; then
    echo 'FAIL: the rejecting server must fail the handshake'; exit 1
fi
rm /cert/jssecacerts
ORACLEDB_PORT=18444 /app/initialize-oracle-truststore.sh >/tmp/failed-handshake.log 2>&1
keytool -exportcert -alias "$ORACLEDB_HOST" -keystore /cert/jssecacerts \
    -storepass:env ORACLEDB_SECRET -file /tmp/failed-handshake.der >/tmp/failed-handshake-export.log 2>&1
cmp /tmp/failed-handshake.der /tmp/expected.der
echo 'PASS: a certificate received before a failed handshake is still imported'

mv /cert/jssecacerts /tmp/valid-truststore
if ORACLEDB_PORT=1 /app/initialize-oracle-truststore.sh >/tmp/refused-connection.log 2>&1; then
    echo 'FAIL: an unreachable server must fail initialization'; exit 1
fi
[ ! -e /cert/jssecacerts ]
echo 'PASS: an unreachable server produces no published truststore'

if ORACLEDB_SECRET=short /app/initialize-oracle-truststore.sh >/tmp/failed-import.log 2>&1; then
    echo 'FAIL: an invalid keystore password must fail initialization'; exit 1
fi
[ ! -e /cert/jssecacerts ]
echo 'PASS: a failed keytool import produces no published truststore'

cp /tmp/valid-truststore /cert/jssecacerts
if ORACLEDB_PORT=1 /app/initialize-oracle-truststore.sh >/tmp/refused-retry.log 2>&1; then
    echo 'FAIL: an unsuccessful retry must fail initialization'; exit 1
fi
cmp /tmp/valid-truststore /cert/jssecacerts
echo 'PASS: an unsuccessful retry preserves the existing complete truststore'

if ORACLEDB_SECRET= /app/initialize-oracle-truststore.sh >/tmp/missing-secret.log 2>&1; then
    echo 'FAIL: missing configuration must fail initialization'; exit 1
fi
echo 'PASS: missing configuration fails immediately'

[ "$(find /cert -mindepth 1 -maxdepth 1 | wc -l)" -eq 1 ]
echo 'PASS: temporary certificate material is cleaned up'
