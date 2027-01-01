package ca.bc.gov.nrs.csp.backend.service.reporting;

import javax.sql.DataSource;
import javax.sql.RowSetMetaData;
import javax.sql.rowset.CachedRowSet;
import javax.sql.rowset.RowSetMetaDataImpl;
import javax.sql.rowset.RowSetProvider;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.lang.reflect.Proxy;
import java.math.BigDecimal;
import java.net.URISyntaxException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.CallableStatement;
import java.sql.Connection;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.sql.Types;
import java.time.LocalDateTime;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Stream;

/**
 * A stand-in database for filling the real report layouts in tests. Each report query gets fixture
 * rows built from the fields its layouts declare, so a report fills with data and no Oracle.
 */
public final class FixtureReportDatabase {

    private static final Pattern QUERY = Pattern.compile("<query language=\"(\\w+)\"><!\\[CDATA\\[(.*?)]]></query>", Pattern.DOTALL);
    private static final Pattern PROCEDURE = Pattern.compile("\\{\\s*call\\s+(\\w+)", Pattern.CASE_INSENSITIVE);
    private static final Pattern FIELD = Pattern.compile("<field name=\"([^\"]+)\" class=\"([\\w.]+)\"");
    private static final String SQL_QUERY = "SQL";

    /** With the row number after it, a user ID as long as a 20-character BCeID name makes it. */
    public static final String LONG_USER_ID = "BCEID\\COAST_LUMBER_USERS_";

    private final Map<String, Map<String, String>> fieldsByQuery = new LinkedHashMap<>();
    private final int rowsPerQuery;
    private final Map<String, Integer> rowsByProcedure;

    public FixtureReportDatabase(int rowsPerQuery) {
        this(rowsPerQuery, Map.of());
    }

    /** Overrides the row count for named procedures, such as CSP_SP_RPT_06. */
    public FixtureReportDatabase(int rowsPerQuery, Map<String, Integer> rowsByProcedure) {
        this.rowsPerQuery = rowsPerQuery;
        this.rowsByProcedure = rowsByProcedure;
        try (Stream<Path> layouts = Files.list(Path.of(getClass().getResource("/reports").toURI()))) {
            layouts.filter(p -> p.toString().endsWith(".jrxml")).forEach(this::readLayout);
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        } catch (URISyntaxException e) {
            throw new IllegalStateException(e);
        }
    }

    public DataSource dataSource() {
        Connection connection = (Connection) proxy(Connection.class, (method, args) -> switch (method) {
            case "prepareCall" -> statement(queryKey((String) args[0]));
            case "prepareStatement" -> statement(SQL_QUERY);
            default -> null;
        });
        return (DataSource) proxy(DataSource.class, (method, args) -> "getConnection".equals(method) ? connection : null);
    }

    private void readLayout(Path layout) {
        String jrxml;
        try {
            jrxml = Files.readString(layout, StandardCharsets.UTF_8);
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
        Matcher query = QUERY.matcher(jrxml);
        if (!query.find()) return;
        String key = "sql".equals(query.group(1)) ? SQL_QUERY : queryKey(query.group(2));
        Map<String, String> fields = fieldsByQuery.computeIfAbsent(key, k -> new LinkedHashMap<>());
        Matcher field = FIELD.matcher(jrxml);
        while (field.find()) fields.putIfAbsent(field.group(1), field.group(2));
    }

    private static String queryKey(String sql) {
        Matcher procedure = PROCEDURE.matcher(sql);
        return procedure.find() ? procedure.group(1).toUpperCase() : SQL_QUERY;
    }

    private Object statement(String queryKey) {
        return proxy(CallableStatement.class, (method, args) -> switch (method) {
            case "getObject", "executeQuery", "getResultSet" -> rows(queryKey);
            case "execute" -> true;
            default -> null;
        });
    }

    private CachedRowSet rows(String queryKey) {
        Map<String, String> fields = fieldsByQuery.get(queryKey);
        if (fields == null) throw new IllegalStateException("No layout declares the query " + queryKey);
        try {
            CachedRowSet rows = RowSetProvider.newFactory().createCachedRowSet();
            RowSetMetaData meta = new RowSetMetaDataImpl();
            meta.setColumnCount(fields.size());
            int column = 1;
            for (Map.Entry<String, String> field : fields.entrySet()) {
                meta.setColumnName(column, field.getKey());
                meta.setColumnLabel(column, field.getKey());
                meta.setColumnType(column, sqlType(field.getValue()));
                meta.setNullable(column, RowSetMetaData.columnNullable);
                column++;
            }
            rows.setMetaData(meta);
            int rowCount = rowsByProcedure.getOrDefault(queryKey, rowsPerQuery);
            for (int row = 1; row <= rowCount; row++) {
                rows.moveToInsertRow();
                column = 1;
                for (Map.Entry<String, String> field : fields.entrySet()) {
                    rows.updateObject(column, value(field.getKey(), field.getValue(), column, row));
                    column++;
                }
                rows.insertRow();
                rows.moveToCurrentRow();
            }
            rows.beforeFirst();
            return rows;
        } catch (SQLException e) {
            throw new IllegalStateException(e);
        }
    }

    private static int sqlType(String javaClass) {
        return switch (javaClass) {
            case "java.math.BigDecimal", "java.lang.Integer", "java.lang.Long", "java.lang.Double" -> Types.NUMERIC;
            case "java.sql.Timestamp", "java.util.Date", "java.sql.Date" -> Types.TIMESTAMP;
            default -> Types.VARCHAR;
        };
    }

    // Distinct per field and row, so a lost cell shows up as a missing value.
    private static Object value(String name, String javaClass, int column, int row) {
        return switch (javaClass) {
            case "java.math.BigDecimal", "java.lang.Integer", "java.lang.Long", "java.lang.Double" ->
                    BigDecimal.valueOf(column * 100L + row, 2);
            case "java.sql.Timestamp", "java.util.Date", "java.sql.Date" ->
                    Timestamp.valueOf(LocalDateTime.of(2024, 3, 1, 0, 0).plusDays(row - 1L));
            default -> "ENTRY_USERID".equals(name) ? LONG_USER_ID + row : name.toLowerCase() + "-" + row;
        };
    }

    private interface Handler {
        Object handle(String method, Object[] args);
    }

    private static Object proxy(Class<?> type, Handler handler) {
        return Proxy.newProxyInstance(FixtureReportDatabase.class.getClassLoader(), new Class<?>[] {type},
                (self, method, args) -> {
                    if ("equals".equals(method.getName())) return self == args[0];
                    if ("hashCode".equals(method.getName())) return System.identityHashCode(self);
                    Object result = handler.handle(method.getName(), args);
                    if (result != null) return result;
                    Class<?> returns = method.getReturnType();
                    if (returns == boolean.class) return false;
                    if (returns == int.class) return 0;
                    if (returns == long.class) return 0L;
                    return null;
                });
    }
}
