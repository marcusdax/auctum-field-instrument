-- auctum-platform tenant vault, first migration (sketch). Source: docs/platform/HANDOFF.md
create table tenant (id uuid primary key, name text not null, plan text not null check (plan in ('exporter','import_house','trading_desk')), created_at timestamptz not null default now());

create table member (id uuid primary key, tenant_id uuid not null references tenant, auth_uid text not null unique, role text not null check (role in ('admin','compliance','trader','viewer')));

create table device (id uuid primary key, tenant_id uuid not null references tenant, public_key_ed25519 bytea not null, public_key_mldsa bytea, paired_at timestamptz not null, revoked_at timestamptz);

create table packet (merkle_root char(64) primary key, tenant_id uuid not null references tenant, device_id uuid not null references device, kind text not null, sealed_at timestamptz not null, received_at timestamptz not null default now(), status text not null check (status in ('accepted','rejected')), reject_code text, reject_reason text, records jsonb not null);

create table plot (id text primary key, tenant_id uuid not null references tenant, farmer_code text not null, area_ha numeric(10,4) not null, geometry_sha256 char(64) not null, packet_root char(64) not null references packet, practice boolean not null default false);

create table lot (id text primary key, tenant_id uuid not null references tenant, net_g bigint not null check (net_g > 0), grade text, intake_root char(64) references packet, eu_traceable boolean not null);

create table lot_plot (lot_id text not null references lot, plot_id text not null references plot, primary key (lot_id, plot_id));

create table container (id text primary key, tenant_id uuid not null references tenant, iso6346 char(11) not null, scale_g bigint not null, seal_root char(64) not null references packet);

create table container_lot (container_id text not null references container, lot_id text not null references lot unique, primary key (container_id, lot_id));

create table decision (id uuid primary key, tenant_id uuid not null references tenant, lot_id text references lot, container_id text references container, verdict text not null check (verdict in ('ship','hold')), reasons jsonb not null, decided_by uuid references member, decided_at timestamptz not null default now(), supersedes uuid references decision, check ((lot_id is null) <> (container_id is null)));

create table filing (id uuid primary key, tenant_id uuid not null references tenant, container_id text not null references container, status text not null check (status in ('draft','ready','submitted','accepted','rejected')), traces_reference text, payload jsonb not null, payload_sha256 char(64) not null, submitted_by uuid references member, submitted_at timestamptz);

create table payment_attest (id uuid primary key, tenant_id uuid not null references tenant, lot_id text not null references lot, farmer_code text not null, paid_usd numeric(14,4) not null, floor_usd numeric(14,4) not null, share_pct numeric(7,4) not null, packet_root char(64) not null references packet);

create table outbox (event_id uuid primary key, tenant_id uuid not null, topic text not null, payload jsonb not null, created_at timestamptz not null default now(), published_at timestamptz);

alter table lot enable row level security;
create policy lot_tenant on lot using (tenant_id = current_setting('app.tenant_id')::uuid);
-- the same policy on every tenant table; a CI test fails if a table with tenant_id has none
