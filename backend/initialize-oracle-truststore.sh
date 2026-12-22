#!/bin/sh
set -eu

: "${ORACLEDB_HOST:?ORACLEDB_HOST is required}"
: "${ORACLEDB_PORT:?ORACLEDB_PORT is required}"
: "${ORACLEDB_SECRET:?ORACLEDB_SECRET is required}"

certificate_directory=/cert
mkdir -p "$certificate_directory"
temporary_directory=$(mktemp -d "$certificate_directory/.oracle-truststore.XXXXXX")
trap 'rm -rf "$temporary_directory"' EXIT HUP INT TERM

# Preserve the retired Forest Client helper's certificate-fetch/import behavior.
# Publish the truststore only after certificate retrieval and import succeed.
# s_client can fail the handshake (e.g. weak DH parameters) after receiving the certificate, which
# is all we need. If no certificate arrived, the x509 step below fails.
timeout 30s openssl s_client -connect "${ORACLEDB_HOST}:${ORACLEDB_PORT}" -showcerts \
    </dev/null > "$temporary_directory/certificate-chain.pem" || true
openssl x509 -in "$temporary_directory/certificate-chain.pem" \
    -outform pem -out "$temporary_directory/oracle.pem"
keytool -importcert -alias "$ORACLEDB_HOST" \
    -keystore "$temporary_directory/jssecacerts" \
    -file "$temporary_directory/oracle.pem" \
    -storepass:env ORACLEDB_SECRET -noprompt
mv "$temporary_directory/jssecacerts" "$certificate_directory/jssecacerts"
echo "Oracle truststore initialized."
