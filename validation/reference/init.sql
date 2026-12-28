CREATE TABLE IF NOT EXISTS items (id integer PRIMARY KEY, payload text NOT NULL);
INSERT INTO items SELECT g, repeat(md5(g::text), 8) FROM generate_series(0, 9999) g ON CONFLICT DO NOTHING;
