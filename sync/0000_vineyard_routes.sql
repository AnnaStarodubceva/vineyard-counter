CREATE TABLE route_measurements (
  owner_id TEXT NOT NULL,
  route_code TEXT NOT NULL,
  row_number INTEGER NOT NULL CHECK (row_number > 0),
  count INTEGER NOT NULL CHECK (count BETWEEN 0 AND 1000000),
  side TEXT NOT NULL CHECK (side IN ('left', 'right')),
  saved_at TEXT NOT NULL,
  saved_ms INTEGER NOT NULL,
  method TEXT NOT NULL CHECK (method IN ('manual', 'auto', 'mixed')),
  status TEXT NOT NULL CHECK (status IN ('partial', 'complete')),
  PRIMARY KEY (owner_id, route_code, row_number)
) WITHOUT ROWID;
