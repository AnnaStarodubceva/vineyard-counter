ALTER TABLE route_measurements ADD COLUMN details TEXT NOT NULL DEFAULT '{}';

CREATE TABLE field_routes (
  owner_id TEXT NOT NULL,
  route_code TEXT NOT NULL,
  name TEXT NOT NULL,
  PRIMARY KEY (owner_id, route_code)
) WITHOUT ROWID;

CREATE TABLE field_devices (
  owner_id TEXT NOT NULL,
  route_code TEXT NOT NULL,
  side TEXT NOT NULL CHECK (side IN ('left', 'right')),
  user_id TEXT NOT NULL,
  device_id TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner', 'operator')),
  PRIMARY KEY (owner_id, route_code, side),
  UNIQUE (user_id, device_id, route_code)
) WITHOUT ROWID;

CREATE TABLE field_invites (
  token TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  route_code TEXT NOT NULL,
  side TEXT NOT NULL CHECK (side IN ('left', 'right')),
  expires_at INTEGER NOT NULL,
  claimed_by TEXT,
  claimed_device TEXT
) WITHOUT ROWID;

CREATE UNIQUE INDEX field_route_owner_side ON field_devices(owner_id, route_code) WHERE role = 'owner';
