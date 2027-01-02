import pg from 'pg';
import { createBlobLayer, externalize } from './pack-blobs.js';
import { sweepPackPictures as sweepPictures } from './pack-blob-sweep.js';
import { OPEN_IDS } from './staff-access.js';
import { createLabPlansTables } from './lab-plans.js';

export const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL?.includes('localhost') ? false : { rejectUnauthorized: false },
  // Safety net: a lock wait fails after 15s instead of hanging a request forever, and a transaction left idle (a request
  // that died mid-way) is killed after 60s so its locks and connection come back. Legitimate waits here are sub-second.
  options: '-c lock_timeout=15000 -c idle_in_transaction_session_timeout=60000',
  max: Number(process.env.PG_POOL_MAX) || 20
});
// A connection the database drops (idle-in-transaction timeout, a restart, a network blip) emits 'error' on its client. With nobody
// listening, Node treats that as fatal and the whole service goes down. Log it, mark the client dead, and make sure a dead client is
// destroyed on release instead of being handed to the next request.
pool.on('connect', client => client.on('error', e => { client.__dead = true; console.error('postgres client error:', e.message); }));
pool.on('error', e => console.error('postgres pool error:', e.message));
const connectOnce = pool.connect.bind(pool);
// Big pictures are kept out of the JSON that goes into the database (see pack-blobs.js): every query through the pool or a checked-out client has them swapped for
// references on the way in and back into the same data URLs on the way out, so the rest of the service never sees the difference.
const rawQuery = pool.query.bind(pool);
export const packBlobs = createBlobLayer(rawQuery);
pool.query = packBlobs.wrap(rawQuery);
pool.connect = async (...args) => {
  if (args.length) return connectOnce(...args);
  const client = await connectOnce(), release = client.release.bind(client);
  client.query = packBlobs.wrap(client.query.bind(client), { own: true });
  client.release = err => { delete client.query; return release(err ?? (client.__dead ? true : undefined)); };
  return client;
};

// Moves the pictures already inside stored packs, published snapshots and version history out into pack_blobs. Safe to run again and while the service is in use:
// each row is locked while it is rewritten, a row with nothing left to move is skipped, and updated_at (the mark of a person's last edit) is left alone.
export async function migratePackPictures({ log = console, pauseMs = 25 } = {}) {
  const targets = [['tech_packs', 'id', 'data'], ['tech_packs', 'id', 'published_data'], ['tech_pack_versions', 'id', 'data']];
  const out = { rows: 0, moved: 0, pictures: 0, bytesBefore: 0, bytesAfter: 0 };
  for (const [table, idCol, col] of targets) {
    const ids = (await rawQuery(`select ${idCol}::text id from ${table} where ${col} is not null order by ${idCol}`)).rows.map(r => r.id);
    for (const id of ids) {
      const client = await connectOnce();
      try {
        await client.query('begin');
        const row = (await client.query(`select ${col} v, pg_column_size(${col}) size from ${table} where ${idCol}=$1 for update`, [id])).rows[0];
        out.rows++;
        const blobs = new Map(), next = row && row.v ? externalize(row.v, blobs) : null;
        if (row && next && next !== row.v) {
          await packBlobs.save(blobs);
          const after = (await client.query(`update ${table} set ${col}=$2 where ${idCol}=$1 returning pg_column_size(${col}) size`, [id, next])).rows[0];
          out.moved++; out.pictures += blobs.size; out.bytesBefore += Number(row.size); out.bytesAfter += Number(after.size);
        }
        await client.query('commit');
      } catch (e) { await client.query('rollback').catch(() => {}); log.error(`pack pictures not moved for ${table}.${col} ${id}: ${e.message}`); }
      finally { client.release(); }
      if (pauseMs) await new Promise(r => setTimeout(r, pauseMs));
    }
  }
  return out;
}

// Clears out the pack pictures nothing refers to any more (see src/pack-blob-sweep.js). Runs without the picture layer, on a connection of its own.
export const sweepPackPictures = (opts = {}) => sweepPictures({ connect: connectOnce, onTaken: h => packBlobs.forget(h), ...opts });

export async function migrate() {
  await pool.query(`
    create extension if not exists pgcrypto;
    create table if not exists clients (
      id uuid primary key default gen_random_uuid(),
      slug text unique not null,
      name text not null,
      email_domains text[] not null default '{}',
      created_at timestamptz not null default now()
    );
    alter table clients add column if not exists status text not null default 'active';
    alter table clients add column if not exists shopify_customer_id text;
    alter table clients add column if not exists total_spent_cents bigint not null default 0;
    alter table clients add column if not exists contact_name text;
    alter table clients add column if not exists contact_email text;
    alter table clients add column if not exists contact_phone text;
    alter table clients add column if not exists website_url text;
    alter table clients add column if not exists notes text;
    alter table clients add column if not exists shopify_order_count integer not null default 0;
    alter table clients add column if not exists shopify_currency text not null default 'USD';
    alter table clients add column if not exists shopify_default_address jsonb;
    alter table clients add column if not exists shopify_synced_at timestamptz;
    alter table clients add column if not exists archived_at timestamptz;
    alter table clients add column if not exists archive_previous_status text;
    alter table clients add column if not exists allowed_emails text[] not null default '{}';
    alter table clients add column if not exists activated_at timestamptz;
    alter table clients add column if not exists welcome_sent_at timestamptz;
    alter table clients add column if not exists tech_pack_comped boolean not null default false;
    alter table clients add column if not exists lab_free boolean not null default false; -- Design Lab charges off on this room: open, no fee, AI never billed
    alter table clients add column if not exists membership_active_until timestamptz;
    alter table clients add column if not exists membership_checked_at timestamptz;
    alter table clients add column if not exists acquisition jsonb;
    alter table clients add column if not exists marketing_opt_out_at timestamptz;
    alter table clients add column if not exists onboarding_status text check (onboarding_status in ('pending','done'));
    alter table clients add column if not exists onboarding jsonb;
    alter table clients add column if not exists onboarding_done_at timestamptz;
    update clients set archived_at=coalesce(archived_at,now()),archive_previous_status=coalesce(archive_previous_status,'active'),status='archived'
      where status in ('archive','archived');
    create table if not exists users (
      id uuid primary key default gen_random_uuid(),
      client_id uuid not null references clients(id),
      email text unique not null,
      name text,
      role text not null default 'client' check (role in ('client','admin')),
      created_at timestamptz not null default now()
    );
    -- Who on the team may open which part of the work console (src/staff-access.js). The first time this table is made, everyone who is staff today keeps
    -- everything they can reach now; from then on a new staff sign-in has no row and starts with the owners' default (nothing) until Danielle or Kyle gives access.
    do $$ begin
      if not exists(select 1 from information_schema.tables where table_name='staff_access') then
        create table staff_access (
          user_id uuid primary key references users(id) on delete cascade,
          modules text[] not null default '{}',
          blocked boolean not null default false,
          note text not null default '',
          updated_by uuid references users(id) on delete set null,
          updated_at timestamptz not null default now()
        );
        insert into staff_access(user_id, modules) select id, ARRAY[${OPEN_IDS.map(m => `'${m}'`).join(',')}]::text[] from users where role='admin';
      end if;
    end $$;
    create table if not exists staff_access_log (
      id bigserial primary key,
      user_id uuid,
      user_email text not null default '',
      actor_id uuid,
      actor_email text not null default '',
      change jsonb not null default '{}',
      at timestamptz not null default now()
    );
    create index if not exists staff_access_log_at_idx on staff_access_log (at desc);
    -- The Design Lab (src/lab.js): the brands we watch, what they make (facts and a link, never a copied picture) and each scan.
    create table if not exists lab_brands (
      id uuid primary key default gen_random_uuid(),
      name text not null,
      site text not null default '',
      role text not null default 'reference' check (role in ('reference','price','cuts')),
      note text not null default '',
      enabled boolean not null default true,
      last_scanned_at timestamptz,
      last_scan_note text not null default '',
      created_at timestamptz not null default now()
    );
    create unique index if not exists lab_brands_name_idx on lab_brands (lower(name));
    create table if not exists lab_items (
      id uuid primary key default gen_random_uuid(),
      brand_id uuid references lab_brands(id) on delete cascade,
      source text not null default 'site' check (source in ('feed','page','search','image','manual')),
      url text not null,
      title text not null,
      image_url text not null default '',
      price_cents integer,
      currency text not null default 'USD',
      category text not null default 'other',
      attrs jsonb not null default '{}',
      sellthrough jsonb,
      heat integer,
      summary text not null default '',
      status text not null default 'new' check (status in ('new','saved','hidden')),
      note text not null default '',
      first_seen_at timestamptz not null default now(),
      last_seen_at timestamptz not null default now(),
      published_at timestamptz,
      read_at timestamptz
    );
    create unique index if not exists lab_items_url_idx on lab_items (url);
    alter table lab_items add column if not exists photo bytea; -- a piece added from a photo or screenshot keeps the picture
    create index if not exists lab_items_brand_idx on lab_items (brand_id, last_seen_at desc);
    create index if not exists lab_items_cat_idx on lab_items (category, first_seen_at desc);
    create table if not exists lab_scans (
      id bigserial primary key,
      brand_id uuid references lab_brands(id) on delete cascade,
      started_at timestamptz not null default now(),
      finished_at timestamptz,
      method text not null default '',
      found integer not null default 0,
      added integer not null default 0,
      blocked boolean not null default false,
      note text not null default '',
      cost_cents numeric not null default 0,
      by_user uuid references users(id) on delete set null
    );
    create index if not exists lab_scans_at_idx on lab_scans (started_at desc);
    -- Design Lab line plans (src/lab-plan.js): a season's assortment, one row per planned piece, with its target price, estimated landed cost and quantity.
    create table if not exists lab_plans (
      id uuid primary key default gen_random_uuid(),
      name text not null,
      season text not null default '',
      brief text not null default '',
      summary text not null default '',
      status text not null default 'draft' check (status in ('draft','approved')),
      cost_cents numeric not null default 0,
      created_by uuid references users(id) on delete set null,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );
    alter table lab_plans add column if not exists program jsonb;
    create table if not exists lab_plan_lines (
      id uuid primary key default gen_random_uuid(),
      plan_id uuid not null references lab_plans(id) on delete cascade,
      category text not null default 'other',
      role text not null default 'core' check (role in ('core','trend','hero','entry')),
      name text not null,
      brief text not null default '',
      twist text not null default '',
      rationale text not null default '',
      price_cents integer,
      cost_cents integer,
      qty integer not null default 0,
      refs uuid[] not null default '{}',
      status text not null default 'planned' check (status in ('planned','dropped','in_concept','approved','tech_pack')),
      sort integer not null default 0,
      created_at timestamptz not null default now()
    );
    create index if not exists lab_plan_lines_plan_idx on lab_plan_lines (plan_id, sort);
    -- Design Lab concepts (src/lab-concepts.js): our own take on a planned piece, its picture, how close it sits to what inspired it, the team's comments and verdict.
    create table if not exists lab_concepts (
      id uuid primary key default gen_random_uuid(),
      plan_id uuid references lab_plans(id) on delete cascade,
      line_id uuid references lab_plan_lines(id) on delete set null,
      parent_id uuid references lab_concepts(id) on delete set null,
      name text not null,
      category text not null default 'other',
      role text not null default 'core',
      spec jsonb not null default '{}',
      twist text not null default '',
      price_cents integer,
      cost_cents integer,
      qty integer not null default 0,
      refs uuid[] not null default '{}',
      image bytea,
      thumb bytea,
      image_note text not null default '',
      status text not null default 'draft' check (status in ('draft','approved','rejected','tech_pack')),
      closeness jsonb,
      override_reason text not null default '',
      rejected_reason text not null default '',
      approved_by uuid references users(id) on delete set null,
      approved_at timestamptz,
      product_id uuid, -- the products table is made further down, so this is not a foreign key
      created_by uuid references users(id) on delete set null,
      cost_ai numeric not null default 0,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );
    alter table lab_concepts add column if not exists raw bytea; -- the picture before the logo and graphics were laid on, so they can be placed again without drawing it again
    -- a line plan can be designed for a client (Future Basics' design service): their brand words for the assistant, and whether they see it in their hub
    alter table lab_plans add column if not exists client_id uuid references clients(id) on delete set null;
    alter table lab_plans add column if not exists brand jsonb;
    alter table lab_plans add column if not exists shared_at timestamptz;
    -- the client's say on a concept of theirs, from the hub
    alter table lab_concepts add column if not exists client_verdict text not null default '';
    alter table lab_concepts add column if not exists client_note text not null default '';
    alter table lab_concepts add column if not exists client_at timestamptz;
    create table if not exists lab_studio_docs ( -- a concept's picture as layers in the studio, and the picture it had before the studio
      concept_id uuid primary key references lab_concepts(id) on delete cascade,
      doc jsonb not null default '{}',
      original bytea,
      applied_at timestamptz,
      updated_by uuid references users(id) on delete set null,
      updated_at timestamptz not null default now()
    );
    create index if not exists lab_concepts_plan_idx on lab_concepts (plan_id, created_at desc);
    create index if not exists lab_concepts_line_idx on lab_concepts (line_id);
    -- a room's sales for line planning (src/lab-sales.js): each file or store read, and its totals (units and revenue a product, a channel and a
    -- month). client_id null is Future Basics' own. No order, customer or address is kept.
    create table if not exists lab_sales_imports (
      id uuid primary key default gen_random_uuid(),
      client_id uuid references clients(id) on delete cascade,
      source text not null check (source in ('upload','shopify')),
      label text not null default '',
      rows integer not null default 0,
      units integer not null default 0,
      revenue_cents bigint not null default 0,
      period_from text,
      period_to text,
      note text not null default '',
      created_by uuid,
      created_at timestamptz not null default now()
    );
    create table if not exists lab_sales (
      id bigserial primary key,
      import_id uuid not null references lab_sales_imports(id) on delete cascade,
      client_id uuid references clients(id) on delete cascade,
      product text not null,
      category text not null default 'other',
      channel text not null default 'other',
      period text,
      units integer not null default 0,
      revenue_cents bigint not null default 0
    );
    create index if not exists lab_sales_client on lab_sales (client_id);
    -- beside the totals: units that came back, units by category and size (the size curve), and what is on hand a product now
    alter table lab_sales add column if not exists returned integer not null default 0;
    alter table lab_sales_imports add column if not exists stock_rows integer not null default 0;
    create table if not exists lab_sales_sizes (
      id bigserial primary key,
      import_id uuid not null references lab_sales_imports(id) on delete cascade,
      client_id uuid references clients(id) on delete cascade,
      category text not null,
      size text not null,
      units integer not null default 0
    );
    create index if not exists lab_sales_sizes_client on lab_sales_sizes (client_id);
    create table if not exists lab_sales_stock (
      id bigserial primary key,
      import_id uuid not null references lab_sales_imports(id) on delete cascade,
      client_id uuid references clients(id) on delete cascade,
      product text not null,
      category text not null default 'other',
      on_hand integer not null default 0
    );
    create index if not exists lab_sales_stock_client on lab_sales_stock (client_id);
    -- what a room tells the line planner itself (src/lab-signals.js): its calendar of pop-ups, events, drops and wholesale dates, and what
    -- customers asked for and could not get, kept as a count a product or a search (never a person). client_id null is Future Basics' own.
    create table if not exists lab_plan_events (
      id uuid primary key default gen_random_uuid(),
      client_id uuid references clients(id) on delete cascade,
      name text not null,
      kind text not null default 'other',
      city text not null default '',
      starts_on date not null,
      ends_on date,
      expected integer,
      note text not null default '',
      created_by uuid,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );
    create index if not exists lab_plan_events_client on lab_plan_events (client_id, starts_on);
    create table if not exists lab_demand (
      id bigserial primary key,
      batch uuid not null,
      batch_label text not null default '',
      client_id uuid references clients(id) on delete cascade,
      kind text not null default 'request',
      label text not null,
      category text not null default 'other',
      count integer not null default 1,
      created_by uuid,
      created_at timestamptz not null default now()
    );
    create index if not exists lab_demand_client on lab_demand (client_id);
    create index if not exists lab_demand_batch on lab_demand (batch);
    -- demand from public sources (src/lab-market.js): each read by the assistant or Google Trends export, and the signals it gave, each with the
    -- page it came from. client_id null is Future Basics' own.
    create table if not exists lab_market_reads (
      id uuid primary key default gen_random_uuid(),
      client_id uuid references clients(id) on delete cascade,
      source text not null default 'web' check (source in ('web','trends')),
      label text not null default '',
      status text not null default 'done' check (status in ('running','done','failed')),
      note text not null default '',
      summary text not null default '',
      terms jsonb,
      created_by uuid,
      created_at timestamptz not null default now(),
      finished_at timestamptz
    );
    create index if not exists lab_market_reads_client on lab_market_reads (client_id, created_at desc);
    create table if not exists lab_market_signals (
      id bigserial primary key,
      read_id uuid not null references lab_market_reads(id) on delete cascade,
      client_id uuid references clients(id) on delete cascade,
      term text not null,
      category text not null default 'other',
      direction text not null,
      change_pct numeric,
      what text not null default '',
      source_name text not null default '',
      source_url text not null default '',
      published text not null default '',
      kind text not null default 'press',
      peak text not null default ''
    );
    create index if not exists lab_market_signals_client on lab_market_signals (client_id);
    create index if not exists lab_sales_import on lab_sales (import_id);
    create table if not exists lab_concept_comments (
      id bigserial primary key,
      concept_id uuid not null references lab_concepts(id) on delete cascade,
      user_id uuid references users(id) on delete set null,
      name text not null default '',
      body text not null,
      at timestamptz not null default now()
    );
    create index if not exists lab_concept_comments_idx on lab_concept_comments (concept_id, at);
    alter table lab_concept_comments add column if not exists by_client boolean not null default false;
    -- a comment can be pinned to a spot on the picture or the flats, and resolved once it is dealt with; 'share' marks one left on a review link
    alter table lab_concept_comments add column if not exists pin jsonb;
    alter table lab_concept_comments add column if not exists resolved_at timestamptz;
    alter table lab_concept_comments add column if not exists via text not null default '';
    -- the studio keeps every version of a concept's picture it was asked to keep or applied, so two can be put side by side
    create table if not exists lab_studio_versions (
      id uuid primary key default gen_random_uuid(),
      concept_id uuid not null references lab_concepts(id) on delete cascade,
      n integer not null,
      doc jsonb not null default '{}',
      jpeg bytea not null,
      thumb bytea not null,
      note text not null default '',
      applied boolean not null default false,
      created_by uuid references users(id) on delete set null,
      created_at timestamptz not null default now(),
      unique(concept_id, n)
    );
    -- a view-only link to a concept for a client or a factory to review and comment on (src/lab-share-routes.js)
    create table if not exists lab_shares (
      id uuid primary key default gen_random_uuid(),
      concept_id uuid not null references lab_concepts(id) on delete cascade,
      token_hash text not null unique,
      audience text not null default 'client' check (audience in ('client','factory','other')),
      label text not null default '',
      created_by uuid references users(id) on delete set null,
      created_at timestamptz not null default now(),
      expires_at timestamptz,
      revoked_at timestamptz,
      opened_at timestamptz,
      opens integer not null default 0
    );
    create table if not exists lab_concept_models ( -- 3D try-on: the concept's design painted on a 3D model by the outside service (src/lab-tryon-routes.js)
      id uuid primary key default gen_random_uuid(),
      concept_id uuid not null references lab_concepts(id) on delete cascade,
      provider text not null default '',
      model text,
      task_id text,
      status text not null default 'running' check (status in ('running','done','failed')),
      source text not null default 'concept' check (source in ('concept','canvas')),
      image bytea,
      image_hash text not null default '',
      glb bytea,
      thumb bytea,
      triangles integer,
      textured boolean not null default false,
      credits numeric,
      error text not null default '',
      requested_by uuid references users(id) on delete set null,
      created_at timestamptz not null default now(),
      completed_at timestamptz
    );
    create index if not exists lab_concept_models_idx on lab_concept_models (concept_id, created_at desc);
    create table if not exists lab_fonts ( -- fonts the studio can set type in on every machine (uploaded once, served from here)
      id uuid primary key default gen_random_uuid(),
      name text not null,
      family text not null,
      format text not null check (format in ('ttf','otf','woff','woff2')),
      bytes bytea not null,
      created_by uuid references users(id) on delete set null,
      created_at timestamptz not null default now()
    );
    create table if not exists lab_polls ( -- a customer poll on a range: a link, the pieces in it, and the votes (src/lab-lookbook.js)
      id uuid primary key default gen_random_uuid(),
      plan_id uuid not null references lab_plans(id) on delete cascade,
      token_hash text not null unique,
      title text not null default '',
      intro text not null default '',
      concept_ids uuid[] not null default '{}',
      created_by uuid references users(id) on delete set null,
      created_at timestamptz not null default now(),
      expires_at timestamptz,
      closed_at timestamptz,
      opens integer not null default 0
    );
    create table if not exists lab_poll_votes (
      id bigserial primary key,
      poll_id uuid not null references lab_polls(id) on delete cascade,
      concept_id uuid not null references lab_concepts(id) on delete cascade,
      voter_key text not null,
      voter_name text not null default '',
      voter_email text not null default '',
      vote text not null check (vote in ('yes','maybe','no')),
      price text not null default '' check (price in ('','low','fair','high')),
      note text not null default '',
      at timestamptz not null default now(),
      unique (poll_id, concept_id, voter_key)
    );
    create table if not exists lab_art (
      id uuid primary key default gen_random_uuid(),
      plan_id uuid references lab_plans(id) on delete cascade,
      concept_id uuid references lab_concepts(id) on delete cascade,
      name text not null default '',
      png bytea not null,
      thumb bytea not null,
      prompt text not null default '',
      model text not null default '',
      created_at timestamptz not null default now()
    );
    -- the graphics library: every artwork stays, whatever made it (a plan, a concept, the studio, the library, an upload), even when the plan or concept goes
    alter table lab_art add column if not exists in_library boolean not null default true;
    alter table lab_art add column if not exists tags text[] not null default '{}';
    alter table lab_art add column if not exists source text not null default 'plan';
    alter table lab_art add column if not exists technique_id uuid;
    alter table lab_art add column if not exists created_by uuid references users(id) on delete set null;
    alter table lab_art add column if not exists doc jsonb; -- the layers a graphic was built from in the studio, so it can be reworked
    alter table lab_art add column if not exists meta jsonb; -- what else a picture is: an all-over repeat keeps its type and size in inches here
    -- what factories really charge for a decoration, against what the Lab estimated for the same size, colours and quantity (src/lab-decor.js)
    create table if not exists lab_decor_quotes (
      id uuid primary key default gen_random_uuid(),
      technique_id uuid,
      base text not null default 'screen print',
      supplier text not null default '',
      width_in numeric not null default 4,
      height_in numeric not null default 4,
      colours int not null default 1,
      qty int not null default 300,
      unit_cents int not null,
      setup_cents int not null default 0,
      actual_cents int not null,
      estimate_cents int not null,
      concept_id uuid references lab_concepts(id) on delete set null,
      placement text not null default '',
      note text not null default '',
      created_by uuid references users(id) on delete set null,
      created_at timestamptz not null default now()
    );
    create index if not exists lab_decor_quotes_tech on lab_decor_quotes(technique_id, created_at desc);
    -- Self-serve Design Lab: a client's room opens the Lab for a period, with some AI generations included and the rest metered (src/lab-access.js).
    -- Everything a client makes in the Lab carries their client_id, so they see their own work and nothing else; staff see all of it.
    alter table lab_concepts add column if not exists client_id uuid references clients(id) on delete set null;
    alter table lab_art add column if not exists client_id uuid references clients(id) on delete set null;
    alter table lab_fonts add column if not exists client_id uuid references clients(id) on delete cascade;
    alter table lab_decor_quotes add column if not exists client_id uuid references clients(id) on delete set null;
    create index if not exists lab_concepts_client on lab_concepts(client_id);
    -- A graphic's embroidery, kept: the last digitized result (its settings, the review, the sew-out picture and the stitch files themselves),
    -- so opening the graphic again shows it as it was left and a download is the same file every time (src/lab-emb-saved.js). One a graphic.
    create table if not exists lab_art_embroidery (
      art_id uuid primary key references lab_art(id) on delete cascade,
      width_in numeric not null,
      score int not null default 0,
      stitches int not null default 0,
      request jsonb not null default '{}',   -- what it was digitized with (width, cloth, fabric, thread limit, stitch settings, thread edits)
      ui_state jsonb not null default '{}',  -- the embroidery window's own controls, to set them again
      answer jsonb not null default '{}',    -- the result the window shows (review, threads, playback frames), without the pictures
      preview bytea not null,                -- the sew-out, JPEG
      dst bytea not null,
      exp bytea not null,
      zip bytea,                             -- the package (artwork, sew-out, stitch files, thread list), built when first asked for
      saved_by uuid references users(id) on delete set null,
      saved_at timestamptz not null default now()
    );
    -- What was sent to a client's room from the library (the files went into the room's All files), so the graphic shows where it has gone
    create table if not exists lab_art_sends (
      id uuid primary key default gen_random_uuid(),
      art_id uuid references lab_art(id) on delete set null,
      client_id uuid not null references clients(id) on delete cascade,
      copy_art_id uuid references lab_art(id) on delete set null, -- the copy put in that room's Design Lab library, when one was
      files jsonb not null default '[]',
      note text,
      sent_by uuid references users(id) on delete set null,
      created_at timestamptz not null default now()
    );
    create index if not exists lab_art_sends_art on lab_art_sends(art_id, created_at desc);
    -- work that takes minutes (concepts being designed, drawn and checked): kept here as well as in the server's memory, so a page asking after it
    -- gets the truth after a restart (src/lab-concept-routes.js marks what was running when it starts again)
    create table if not exists lab_jobs (id uuid primary key, owner uuid, actor uuid, status text not null default 'running', result jsonb, error text,
      created_at timestamptz not null default now(), updated_at timestamptz not null default now());
    create index if not exists lab_art_client on lab_art(client_id);
    create or replace function lab_concept_client() returns trigger language plpgsql as $$
      begin if new.plan_id is not null then select client_id into new.client_id from lab_plans where id=new.plan_id; end if; return new; end $$;
    drop trigger if exists lab_concepts_client on lab_concepts;
    create trigger lab_concepts_client before insert or update of plan_id on lab_concepts for each row execute function lab_concept_client();
    create or replace function lab_art_client() returns trigger language plpgsql as $$
      begin
        if new.client_id is null and new.concept_id is not null then select client_id into new.client_id from lab_concepts where id=new.concept_id; end if;
        if new.client_id is null and new.plan_id is not null then select client_id into new.client_id from lab_plans where id=new.plan_id; end if;
        return new;
      end $$;
    drop trigger if exists lab_art_client on lab_art;
    create trigger lab_art_client before insert on lab_art for each row execute function lab_art_client();
    create or replace function lab_plan_client_cascade() returns trigger language plpgsql as $$
      begin
        update lab_concepts set client_id=new.client_id where plan_id=new.id;
        update lab_art set client_id=new.client_id where plan_id=new.id or concept_id in (select id from lab_concepts where plan_id=new.id);
        return null;
      end $$;
    drop trigger if exists lab_plans_client_cascade on lab_plans;
    create trigger lab_plans_client_cascade after update of client_id on lab_plans for each row execute function lab_plan_client_cascade();
    update lab_concepts c set client_id=p.client_id from lab_plans p where c.plan_id=p.id and c.client_id is distinct from p.client_id;
    update lab_art a set client_id=coalesce((select client_id from lab_concepts where id=a.concept_id),(select client_id from lab_plans where id=a.plan_id)) where a.client_id is null and (a.concept_id is not null or a.plan_id is not null);
    create table if not exists lab_access (
      id uuid primary key default gen_random_uuid(),
      client_id uuid not null references clients(id) on delete cascade,
      status text not null default 'pending' check (status in ('pending','active','ended')),
      source text not null default 'shopify' check (source in ('shopify','comped','dev')),
      fee_cents int not null default 0,
      days int not null default 90,
      included_ai int not null default 40,
      ai_price_cents int not null default 250,
      unpaid_cap_cents int,
      starts_at timestamptz,
      ends_at timestamptz,
      pay_draft_order_id text,
      pay_invoice_url text,
      pay_order_id text,
      paid_at timestamptz,
      ended_at timestamptz,
      created_by uuid references users(id) on delete set null,
      created_at timestamptz not null default now()
    );
    create index if not exists lab_access_client on lab_access(client_id, status, ends_at desc);
    create table if not exists lab_ai_usage ( -- every AI generation in the Lab: whose (null for staff), what kind, how many units it counts for
      id bigserial primary key,
      client_id uuid references clients(id) on delete cascade,
      access_id uuid references lab_access(id) on delete set null,
      user_id uuid references users(id) on delete set null,
      kind text not null,
      units int not null default 1,
      concept_id uuid references lab_concepts(id) on delete set null,
      created_at timestamptz not null default now()
    );
    create index if not exists lab_ai_usage_client on lab_ai_usage(client_id, created_at desc);
    create table if not exists lab_ai_invoices ( -- generations past the included ones, billed in rounds
      id uuid primary key default gen_random_uuid(),
      client_id uuid not null references clients(id) on delete cascade,
      access_id uuid references lab_access(id) on delete set null,
      units int not null,
      amount_cents int not null,
      draft_order_id text,
      invoice_url text,
      order_id text,
      paid_at timestamptz,
      created_at timestamptz not null default now()
    );
    create index if not exists lab_ai_invoices_client on lab_ai_invoices(client_id, created_at desc);
    do $$ begin
      if exists(select 1 from pg_constraint where conname='lab_art_plan_id_fkey' and confdeltype='c') then
        alter table lab_art drop constraint lab_art_plan_id_fkey; alter table lab_art add constraint lab_art_plan_id_fkey foreign key (plan_id) references lab_plans(id) on delete set null;
      end if;
      if exists(select 1 from pg_constraint where conname='lab_art_concept_id_fkey' and confdeltype='c') then
        alter table lab_art drop constraint lab_art_concept_id_fkey; alter table lab_art add constraint lab_art_concept_id_fkey foreign key (concept_id) references lab_concepts(id) on delete set null;
      end if;
    end $$;
    create index if not exists lab_art_library_idx on lab_art (created_at desc) where in_library;
    update lab_art set source='concept' where source='plan' and concept_id is not null;
    -- the techniques library: embroidery, print, heat transfer, patches, distressing (src/lab-library.js)
    create table if not exists lab_techniques (
      id uuid primary key default gen_random_uuid(),
      key text unique,
      kind text not null,
      name text not null,
      summary text not null default '',
      base text not null default 'screen print',
      finish jsonb not null default '{}',
      prompt text not null default '',
      art_guide text not null default '',
      factory_note text not null default '',
      sample bytea,
      sample_at timestamptz,
      builtin boolean not null default false,
      archived boolean not null default false,
      created_by uuid references users(id) on delete set null,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );
    alter table lab_techniques add column if not exists rules jsonb; -- what it can make: finest line, inks, size, clearance, stitch density (src/lab-library.js)
    alter table lab_techniques add column if not exists surfaces text[]; -- what it is made on (src/lab-goods.js SURFACES); none: cloth, as every garment technique is
    create table if not exists lab_patterns ( -- what a concept is cut from: a plush's choices, a garment's seam allowance and fabric width (src/lab-pattern.js)
      concept_id uuid primary key references lab_concepts(id) on delete cascade,
      kind text not null,
      spec jsonb not null default '{}',
      updated_by uuid references users(id) on delete set null,
      updated_at timestamptz not null default now()
    );
    create table if not exists lab_assemblies ( -- a hard good's or an electronic product's engineering: its 3D parts, materials, processes and the board (src/lab-assembly.js)
      concept_id uuid primary key references lab_concepts(id) on delete cascade,
      spec jsonb not null default '{}',
      updated_by uuid references users(id) on delete set null,
      updated_at timestamptz not null default now()
    );
    create table if not exists lab_pattern_underlays ( -- a paper sketch (a photo or scan) laid under one view of a shoe, to trace or keep (src/lab-pattern-routes.js)
      concept_id uuid not null references lab_concepts(id) on delete cascade,
      view text not null,
      image bytea not null,
      mime text not null default 'image/jpeg',
      place jsonb not null default '{}', -- x, y, w in the view's inches, opacity
      updated_at timestamptz not null default now(),
      primary key (concept_id, view)
    );
    create table if not exists lab_lasts ( -- 3D lasts for a footwear concept: imported files, or made by the 3D service from the drafted last (src/lab-last-routes.js)
      id uuid primary key default gen_random_uuid(),
      concept_id uuid not null references lab_concepts(id) on delete cascade,
      source text not null default 'upload' check (source in ('upload','draft','photos')),
      name text not null default '',
      status text not null default 'done' check (status in ('running','done','failed')),
      provider text not null default '',
      model text,
      task_id text,
      endpoint text not null default 'image',
      target jsonb not null default '{}',
      stl bytea,
      thumb bytea,
      measures jsonb,
      warnings jsonb not null default '[]',
      units text not null default '',
      file_format text not null default '',
      triangles integer,
      credits numeric,
      error text not null default '',
      requested_by uuid references users(id) on delete set null,
      created_at timestamptz not null default now(),
      completed_at timestamptz
    );
    create index if not exists lab_lasts_idx on lab_lasts (concept_id, created_at desc);
    create table if not exists lab_flats ( -- a concept as measured flats, with every placement and the last "can it be made" check (src/lab-flats.js)
      concept_id uuid primary key references lab_concepts(id) on delete cascade,
      style text not null,
      params jsonb not null,
      placements jsonb not null default '[]',
      check_result jsonb,
      checked_at timestamptz,
      updated_by uuid references users(id) on delete set null,
      updated_at timestamptz not null default now()
    );
    -- the concept's card shows whichever was saved last: the picture (image_at, set whenever the picture changes) or the flat (flat_thumb: the saved
    -- flat's front, or the flat it starts as when none is saved; an empty one when the piece has no flat)
    alter table lab_concepts add column if not exists flat_thumb bytea;
    alter table lab_concepts add column if not exists image_at timestamptz;
    -- the tech pack keeps up with the design by itself (src/lab-pack-sync.js): when a saved change last left the pack behind (null: up to date),
    -- and what was laid into it last time (its signature, the measurements sent, when, and the last error)
    alter table lab_concepts add column if not exists pack_stale_at timestamptz;
    alter table lab_concepts add column if not exists pack_sync jsonb not null default '{}'::jsonb;
    create index if not exists lab_concepts_pack_stale on lab_concepts (pack_stale_at) where pack_stale_at is not null;
    create or replace function lab_concept_image_at() returns trigger language plpgsql as $$
      begin if tg_op = 'INSERT' then if new.image is not null then new.image_at := now(); end if;
      elsif new.image is distinct from old.image then new.image_at := case when new.image is null then null else now() end; end if; return new; end $$;
    drop trigger if exists lab_concepts_image_at on lab_concepts;
    create trigger lab_concepts_image_at before insert or update of image on lab_concepts for each row execute function lab_concept_image_at();
    update lab_concepts set image_at=updated_at where image is not null and image_at is null;
    create table if not exists lab_technique_photos (
      id uuid primary key default gen_random_uuid(),
      technique_id uuid not null references lab_techniques(id) on delete cascade,
      jpeg bytea not null,
      thumb bytea not null,
      created_at timestamptz not null default now()
    );
    -- the materials, trims and tags library: fabrics, trims and labels kept once and chosen on any concept (src/lab-materials.js)
    create table if not exists lab_materials (
      id uuid primary key default gen_random_uuid(),
      key text unique,
      kind text not null check (kind in ('fabric','trim','tag')),
      name text not null,
      code text not null default '',
      supplier text not null default '',
      price_cents integer not null default 0,
      unit text not null default 'pc',
      moq integer not null default 0,
      lead_days integer not null default 0,
      spec jsonb not null default '{}',
      colours jsonb not null default '[]',
      notes text not null default '',
      swatch bytea,
      thumb bytea,
      builtin boolean not null default false,
      archived boolean not null default false,
      created_by uuid references users(id) on delete set null,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );
    create index if not exists lab_materials_kind_idx on lab_materials(kind) where not archived;
    -- footwear, plush and toy materials, and plastics and acrylics, beside fabrics, trims and tags (src/lab-materials-goods.js)
    do $$ begin
      if exists (select 1 from pg_constraint where conname='lab_materials_kind_check' and pg_get_constraintdef(oid) not like '%plastic%') then
        alter table lab_materials drop constraint lab_materials_kind_check;
        alter table lab_materials add constraint lab_materials_kind_check check (kind in ('fabric','trim','tag','footwear','plush','plastic'));
      end if;
    end $$;
    -- a shoe's drawing in the Studio (src/lab-shoe-draw.js): per view (lateral, medial, top, bottom, back) the line art the image model drew and
    -- its vector panels, as traced and then as the designer edits them
    create table if not exists lab_shoe_drawings (
      concept_id uuid not null references lab_concepts(id) on delete cascade,
      view text not null,
      status text not null default 'pending',
      art bytea,
      drawing jsonb,
      model text not null default '',
      note text not null default '',
      edited boolean not null default false,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now(),
      primary key (concept_id, view)
    );
    create table if not exists lab_concept_views (
      concept_id uuid not null references lab_concepts(id) on delete cascade,
      kind text not null,
      status text not null default 'pending',
      image bytea,
      thumb bytea,
      video bytea,
      mime text,
      model text not null default '',
      note text not null default '',
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now(),
      primary key (concept_id, kind)
    );
    alter table lab_concept_views add column if not exists prev bytea;
    -- the sketch library as it grows: a flat drawn from a concept's picture, kept when it is saved, so the next piece like it starts from it
    -- (no AI); a client's stays in that room, ours are everyone's. The drawings are its own copies (a concept deleted leaves them)
    create table if not exists lab_sketches (
      id uuid primary key default gen_random_uuid(),
      client_id uuid references clients(id) on delete cascade,
      source_concept uuid unique references lab_concepts(id) on delete set null,
      style text not null,
      template text not null,
      label text not null default '',
      words text not null default '',
      construction jsonb not null default '{}',
      m jsonb not null default '{}',
      front bytea not null,
      back bytea,
      thumb bytea not null,
      hidden boolean not null default false,
      created_by text not null default '',
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    ); -- a turn as it was before its last edit by hand (one step of undo)
    do $$ begin
      if not exists(select 1 from information_schema.columns where table_name='users' and column_name='email_verified_at') then
        alter table users add column email_verified_at timestamptz;
        update users set email_verified_at=created_at; -- everyone who exists today has signed in some way already
      end if;
    end $$;
    create table if not exists login_codes (
      id uuid primary key default gen_random_uuid(),
      email text not null,
      code_hash text not null,
      expires_at timestamptz not null,
      consumed_at timestamptz,
      created_at timestamptz not null default now()
    );
    do $$ begin
      if not exists(select 1 from information_schema.columns where table_name='users' and column_name='last_sign_in_at') then
        alter table users add column last_sign_in_at timestamptz;
        -- the only past sign-ins on record are spent email codes; a Google sign-in left no trace before this column
        update users u set last_sign_in_at=lc.at from (select lower(email) email, max(consumed_at) at from login_codes where consumed_at is not null and email not like 'vendor-reveal:%' group by lower(email)) lc where lower(u.email)=lc.email;
      end if;
    end $$;
    create table if not exists preview_sessions (
      id uuid primary key default gen_random_uuid(),
      code_hash text unique not null,
      admin_user_id uuid not null references users(id) on delete cascade,
      client_id uuid not null references clients(id) on delete cascade,
      expires_at timestamptz not null,
      consumed_at timestamptz,
      created_at timestamptz not null default now()
    );
    create table if not exists requests (
      id uuid primary key default gen_random_uuid(),
      client_id uuid not null references clients(id),
      user_id uuid references users(id),
      type text not null,
      title text not null,
      details text not null,
      status text not null default 'submitted',
      due_date date,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );
    create table if not exists files (
      id uuid primary key default gen_random_uuid(),
      client_id uuid not null references clients(id),
      request_id uuid references requests(id),
      uploader_id uuid references users(id),
      original_name text not null,
      storage_name text unique not null,
      mime_type text,
      size_bytes bigint not null,
      created_at timestamptz not null default now()
    );
    create table if not exists invoices (
      id uuid primary key default gen_random_uuid(),
      client_id uuid not null references clients(id),
      number text not null,
      amount_cents integer not null,
      currency text not null default 'USD',
      status text not null check (status in ('draft','due','paid','void')),
      due_date date,
      external_url text,
      created_at timestamptz not null default now(),
      unique(client_id, number)
    );
    create table if not exists projects (
      id uuid primary key default gen_random_uuid(),
      client_id uuid not null references clients(id),
      name text not null,
      status text not null default 'concept',
      milestone text,
      target_date date,
      updated_at timestamptz not null default now()
    );
    alter table projects add column if not exists archived_at timestamptz;
    alter table projects add column if not exists archive_previous_status text;
    update projects set archived_at=coalesce(archived_at,now()),archive_previous_status=coalesce(archive_previous_status,'active'),status='archived'
      where status in ('archive','archived');
    create unique index if not exists projects_client_name_idx on projects(client_id,name);
    create index if not exists clients_archived_at_idx on clients(archived_at);
    create index if not exists projects_client_archived_idx on projects(client_id,archived_at,updated_at desc);
    alter table requests add column if not exists project_id uuid references projects(id) on delete set null;
    alter table requests add column if not exists intake_data jsonb not null default '{}';
    create index if not exists requests_project_idx on requests(project_id,created_at desc);
    create table if not exists products (
      id uuid primary key default gen_random_uuid(),
      client_id uuid not null references clients(id),
      shopify_handle text,
      title text not null,
      status text not null default 'brief',
      current_stage text not null default 'brief',
      owner text,
      target_date date,
      target_quantity integer,
      target_budget_cents integer,
      latest_visual_url text,
      risk_level text not null default 'on-track',
      updated_at timestamptz not null default now(),
      unique(client_id, shopify_handle)
    );
    alter table products add column if not exists shopify_product_id text;
    alter table products add column if not exists shopify_variant_id text;
    alter table products add column if not exists shopify_status text;
    alter table products add column if not exists shopify_inventory_total integer;
    alter table products add column if not exists shopify_variants jsonb not null default '[]';
    alter table products add column if not exists shopify_synced_at timestamptz;
    alter table products add column if not exists source_of_truth text not null default 'shopify';
    alter table products add column if not exists rush_mode boolean not null default false;
    alter table products add column if not exists rush_reason text;
    alter table products add column if not exists rush_activated_at timestamptz;
    alter table products add column if not exists completed_at timestamptz;
    alter table products add column if not exists completed_by uuid;
    update products set completed_at=updated_at where current_stage='delivered' and completed_at is null;
    alter table products add column if not exists rush_activated_by uuid references users(id);
    alter table products add column if not exists description_html text;
    alter table products add column if not exists vendor text;
    alter table products add column if not exists product_type text;
    alter table products add column if not exists template_suffix text;
    alter table products add column if not exists shopify_published_at timestamptz;
    alter table products add column if not exists shopify_publish_error text;
    alter table products add column if not exists shopify_image_url text;
    alter table products add column if not exists shopify_image_alt text;
    alter table products add column if not exists shopify_updated_at timestamptz;
    alter table products add column if not exists project_id uuid references projects(id) on delete set null;
    alter table products add column if not exists waiting_on text;
    alter table requests add column if not exists product_id uuid references products(id);
    -- a product's card photo, set by staff with "Change photo" on its card: shown ahead of the Shopify image and the tech pack's picture (JPEG bytes)
    create table if not exists product_card_photos (
      product_id uuid primary key references products(id) on delete cascade,
      image bytea not null,
      updated_by uuid references users(id) on delete set null,
      updated_at timestamptz not null default now()
    );
    create table if not exists product_briefs (
      product_id uuid primary key references products(id) on delete cascade,
      objective text,
      audience text,
      target_quantity integer,
      target_budget_cents integer,
      delivery_date date,
      decoration text,
      packaging text,
      fulfillment text,
      notes text,
      status text not null default 'draft',
      updated_at timestamptz not null default now()
    );
    create table if not exists milestones (
      id uuid primary key default gen_random_uuid(),
      product_id uuid not null references products(id) on delete cascade,
      name text not null,
      status text not null default 'upcoming',
      due_date date,
      completed_at timestamptz,
      sort_order integer not null default 0
    );
    alter table milestones add column if not exists required boolean not null default true;
    alter table milestones add column if not exists client_visible boolean not null default true;
    alter table milestones add column if not exists responsible_party text not null default 'future-basics';
    alter table milestones add column if not exists notes text;
    create table if not exists quotes (
      id uuid primary key default gen_random_uuid(),
      product_id uuid not null references products(id) on delete cascade,
      version integer not null default 1,
      currency text not null default 'USD',
      quantity integer not null,
      unit_cost_cents integer not null,
      tooling_cents integer not null default 0,
      freight_cents integer not null default 0,
      status text not null default 'draft',
      expires_at date,
      created_at timestamptz not null default now(),
      unique(product_id, version)
    );
    alter table quotes add column if not exists wholesale_cents integer;
    alter table quotes add column if not exists srp_cents integer;
    alter table quotes add column if not exists notes text;
    alter table quotes add column if not exists shopify_draft_order_id text;
    alter table quotes add column if not exists shopify_draft_order_name text;
    alter table quotes add column if not exists shopify_draft_order_status text;
    alter table quotes add column if not exists shopify_invoice_url text;
    alter table quotes add column if not exists shopify_invoice_sent_at timestamptz;
    alter table quotes add column if not exists shopify_order_id text;
    alter table quotes add column if not exists shopify_financial_status text;
    alter table quotes add column if not exists shopify_fulfillment_status text;
    alter table quotes add column if not exists shopify_synced_at timestamptz;
    alter table quotes add column if not exists decided_by uuid references users(id);
    alter table quotes add column if not exists decided_at timestamptz;
    alter table quotes add column if not exists decision_notes text;
    -- how the client signed when they approved a product's quote: { name, at, ip, ua, ink } (ink: a signature_marks id, drawn with a finger in the hub)
    alter table quotes add column if not exists decision_signature jsonb;
    create table if not exists approvals (
      id uuid primary key default gen_random_uuid(),
      product_id uuid not null references products(id) on delete cascade,
      requested_by uuid references users(id),
      decided_by uuid references users(id),
      kind text not null,
      version text not null,
      title text not null,
      status text not null default 'pending',
      notes text,
      requested_at timestamptz not null default now(),
      decided_at timestamptz
    );
    create table if not exists activities (
      id bigserial primary key,
      client_id uuid not null references clients(id),
      product_id uuid references products(id) on delete cascade,
      actor_id uuid references users(id),
      type text not null,
      summary text not null,
      metadata jsonb not null default '{}',
      created_at timestamptz not null default now()
    );
    create table if not exists suppliers (
      id uuid primary key default gen_random_uuid(),
      name text unique not null,
      contact_email text,
      contact_phone text,
      country text,
      lead_time_days integer,
      status text not null default 'active',
      notes text,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );
    create table if not exists product_configurations (
      id uuid primary key default gen_random_uuid(),
      product_id uuid unique not null references products(id) on delete cascade,
      supplier_id uuid references suppliers(id),
      blank_name text,
      material text,
      construction text,
      decoration_method text,
      decoration_locations text[] not null default '{}',
      artwork_width_in numeric(8,2),
      artwork_height_in numeric(8,2),
      colorways text[] not null default '{}',
      sizes text[] not null default '{}',
      variant_plan jsonb not null default '[]',
      packaging text,
      fulfillment text,
      moq integer,
      sample_required boolean not null default true,
      lead_time_days integer,
      notes text,
      status text not null default 'draft',
      updated_at timestamptz not null default now()
    );
    -- what a sample of the product costs the client (the sampling fee): quoted once with the product while a sample is required (src/order-quote-routes.js)
    alter table product_configurations add column if not exists sample_fee_cents integer not null default 0;
    create table if not exists price_tiers (
      id uuid primary key default gen_random_uuid(),
      product_id uuid not null references products(id) on delete cascade,
      min_quantity integer not null,
      max_quantity integer,
      unit_cost_cents integer not null,
      wholesale_cents integer not null,
      srp_cents integer,
      setup_cents integer not null default 0,
      freight_cents integer not null default 0,
      lead_time_days integer,
      notes text,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now(),
      unique(product_id,min_quantity)
    );
    alter table quotes add column if not exists price_tier_id uuid references price_tiers(id);
    alter table quotes add column if not exists configuration_snapshot jsonb;
    create table if not exists production_runs (
      id uuid primary key default gen_random_uuid(),
      product_id uuid not null references products(id) on delete cascade,
      supplier_id uuid references suppliers(id),
      po_number text unique,
      quantity integer not null,
      unit_cost_cents integer,
      currency text not null default 'USD',
      status text not null default 'planned',
      sample_status text not null default 'not-started',
      ex_factory_date date,
      eta_date date,
      notes text,
      internal_notes text,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );
    create table if not exists qc_inspections (
      id uuid primary key default gen_random_uuid(),
      production_run_id uuid not null references production_runs(id) on delete cascade,
      inspector text,
      status text not null default 'pending',
      inspected_units integer,
      defect_units integer,
      checklist jsonb not null default '{}',
      notes text,
      created_at timestamptz not null default now()
    );
    create table if not exists shipments (
      id uuid primary key default gen_random_uuid(),
      production_run_id uuid not null references production_runs(id) on delete cascade,
      carrier text,
      tracking_number text,
      tracking_url text,
      status text not null default 'preparing',
      destination text,
      shipped_at timestamptz,
      eta_date date,
      delivered_at timestamptz,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );
    create table if not exists assets (
      id uuid primary key default gen_random_uuid(),
      product_id uuid not null references products(id) on delete cascade,
      name text not null,
      kind text not null default 'artwork',
      status text not null default 'working',
      visibility text not null default 'client',
      current_version integer not null default 0,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now(),
      unique(product_id,name)
    );
    create table if not exists asset_versions (
      id uuid primary key default gen_random_uuid(),
      asset_id uuid not null references assets(id) on delete cascade,
      uploader_id uuid references users(id),
      version integer not null,
      original_name text not null,
      storage_name text unique not null,
      mime_type text,
      size_bytes bigint not null,
      notes text,
      created_at timestamptz not null default now(),
      unique(asset_id,version)
    );
    alter table asset_versions add column if not exists uploader_role text;
    update asset_versions av set uploader_role=u.role from users u where u.id=av.uploader_id and av.uploader_role is null;
    alter table assets add column if not exists approved_version_id uuid references asset_versions(id);
    alter table approvals add column if not exists asset_version_id uuid references asset_versions(id);
    create table if not exists comments (
      id uuid primary key default gen_random_uuid(),
      client_id uuid not null references clients(id) on delete cascade,
      product_id uuid not null references products(id) on delete cascade,
      asset_id uuid references assets(id) on delete cascade,
      approval_id uuid references approvals(id) on delete cascade,
      author_id uuid references users(id),
      author_role text not null,
      body text not null,
      visibility text not null default 'client',
      created_at timestamptz not null default now()
    );
    create table if not exists project_messages (
      id uuid primary key default gen_random_uuid(),
      project_id uuid not null references projects(id) on delete cascade,
      client_id uuid not null references clients(id) on delete cascade,
      author_id uuid references users(id) on delete set null,
      author_role text not null check (author_role in ('admin','client')),
      body text not null,
      created_at timestamptz not null default now()
    );
    alter table project_messages add column if not exists reply_to_id uuid references project_messages(id) on delete set null;
    create index if not exists project_messages_thread_idx on project_messages(project_id,created_at);
    create table if not exists project_files (
      id uuid primary key default gen_random_uuid(),
      project_id uuid not null references projects(id) on delete cascade,
      client_id uuid not null references clients(id) on delete cascade,
      message_id uuid references project_messages(id) on delete set null,
      uploader_id uuid references users(id) on delete set null,
      uploader_role text not null check (uploader_role in ('admin','client')),
      original_name text not null,
      storage_name text unique not null,
      mime_type text,
      size_bytes bigint not null,
      created_at timestamptz not null default now()
    );
    create index if not exists project_files_project_idx on project_files(project_id,created_at desc);
    -- Files that belong to the room, not to one product: what a client sends outside a product (like a WhatsApp attachment) and what staff
    -- add for them. A client sees what they sent themselves, and what staff marked client-visible. A factory assigned a pack in a project
    -- sees the project's files staff marked factory-visible, and nothing else.
    create table if not exists room_files (
      id uuid primary key default gen_random_uuid(),
      client_id uuid not null references clients(id) on delete cascade,
      project_id uuid references projects(id) on delete set null,
      product_id uuid references products(id) on delete set null,
      uploader_id uuid references users(id) on delete set null,
      uploader_role text not null check (uploader_role in ('admin','client')),
      original_name text not null,
      storage_name text unique not null,
      mime_type text,
      size_bytes bigint not null,
      note text,
      client_visible boolean not null default false,
      factory_visible boolean not null default false,
      created_at timestamptz not null default now()
    );
    create index if not exists room_files_client_idx on room_files(client_id,created_at desc);
    create index if not exists room_files_project_idx on room_files(project_id) where project_id is not null;
    alter table project_files add column if not exists factory_visible boolean not null default false;
    alter table room_files add column if not exists purpose text;
    -- The vendor information form (src/vendor.js): one row per signed submission, never edited. What was typed is in data_enc, encrypted
    -- (src/vault.js); the columns beside it hold only what a list needs. A new submission supersedes a pending one; approving it supersedes the approved one.
    create table if not exists vendor_submissions (
      id uuid primary key default gen_random_uuid(),
      client_id uuid not null references clients(id) on delete cascade,
      version integer not null,
      status text not null default 'pending' check (status in ('pending','approved','rejected','superseded')),
      company_name text not null,
      contact_name text,
      contact_email text,
      method text not null,
      currency text not null,
      bank_mask text,
      bank_fp text,
      tax_last4 text,
      bank_changed boolean not null default false,
      tax_form_file_id uuid references room_files(id) on delete set null,
      data_enc text not null,
      signed_name text not null,
      signed_title text not null,
      signed_at timestamptz not null default now(),
      signed_ip text,
      submitted_by uuid references users(id) on delete set null,
      reviewed_by uuid references users(id) on delete set null,
      reviewed_at timestamptz,
      review_note text,
      verified_call boolean not null default false,
      created_at timestamptz not null default now(),
      unique(client_id,version)
    );
    create index if not exists vendor_submissions_client_idx on vendor_submissions(client_id,version desc);
    create table if not exists vendor_access_log (
      id uuid primary key default gen_random_uuid(),
      submission_id uuid not null references vendor_submissions(id) on delete cascade,
      user_id uuid references users(id) on delete set null,
      action text not null,
      created_at timestamptz not null default now()
    );
    alter table invoices add column if not exists project_id uuid references projects(id) on delete set null;
    alter table invoices add column if not exists product_id uuid references products(id) on delete set null;
    alter table invoices add column if not exists quote_id uuid references quotes(id) on delete set null;
    alter table invoices add column if not exists shopify_draft_order_id text;
    alter table invoices add column if not exists shopify_draft_order_status text;
    alter table invoices add column if not exists shopify_invoice_sent_at timestamptz;
    alter table invoices add column if not exists shopify_order_id text;
    alter table invoices add column if not exists shopify_financial_status text;
    alter table invoices add column if not exists product_ids uuid[] not null default '{}';
    -- deposit: the sample deposit invoiced when a quote is accepted; balance: the rest, invoiced when production starts
    alter table invoices add column if not exists kind text not null default 'invoice';
    -- when it was paid (set as it turns paid), and the receipt sent for it (src/receipt-pdf.js)
    alter table invoices add column if not exists paid_at timestamptz;
    alter table invoices add column if not exists receipt_sent_at timestamptz;
    alter table invoices add column if not exists receipt_sent_to text;
    alter table invoices add column if not exists shopify_checked_at timestamptz; -- when the invoice check last read its draft order (the least recently checked go first)
    alter table quotes add column if not exists deposit_pct integer;
    create index if not exists invoices_project_idx on invoices(project_id,created_at desc);
    create index if not exists invoices_draft_order_idx on invoices(shopify_draft_order_id);
    update invoices i set project_id=p.project_id,product_id=p.id,quote_id=q.id
      from quotes q join products p on p.id=q.product_id
      where i.client_id=p.client_id and i.number=q.shopify_draft_order_name
        and (i.project_id is null or i.product_id is null or i.quote_id is null);
    create table if not exists tech_packs (
      id uuid primary key default gen_random_uuid(),
      product_id uuid unique not null references products(id) on delete cascade,
      client_id uuid not null references clients(id) on delete cascade,
      version integer not null default 0,
      status text not null default 'draft',
      data jsonb not null default '{}',
      published_data jsonb,
      published_at timestamptz,
      published_by uuid references users(id),
      revisions jsonb not null default '[]',
      created_by uuid references users(id),
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );
    create table if not exists make_requests ( -- "ask Future Basics to make this": a client's request for us to produce a tech pack
      id uuid primary key default gen_random_uuid(),
      client_id uuid not null references clients(id) on delete cascade,
      product_id uuid not null references products(id) on delete cascade,
      tech_pack_id uuid references tech_packs(id) on delete set null,
      qty int,
      note text not null default '',
      status text not null default 'requested' check (status in ('requested','quoting','declined','done')),
      reply text not null default '',
      handled_by uuid references users(id) on delete set null,
      handled_at timestamptz,
      created_at timestamptz not null default now()
    );
    create index if not exists make_requests_open on make_requests(status, created_at desc);
    -- A room's team and its libraries (src/team-routes.js, src/lab-access.js): teammates are the room's users; a teammate taken off the team keeps
    -- their row (their work stays attributed) but can no longer sign in. Materials and techniques a room adds carry its client_id and stay in the room;
    -- Future Basics' rows are client_id null, and of those a room reads only the built-in starter set. Future Basics staff see every room's rows.
    -- added only when missing: an "add column if not exists" locks the whole table even when the column is there, and servers starting together
    -- (or the starting techniques being put in) would wait on each other
    do $$ begin
      if not exists(select 1 from information_schema.columns where table_name='users' and column_name='removed_at') then alter table users add column removed_at timestamptz; end if;
      -- sign out everywhere (src/server.js authenticate): every session issued before this time stops working
      if not exists(select 1 from information_schema.columns where table_name='users' and column_name='sessions_valid_after') then alter table users add column sessions_valid_after timestamptz; end if;
      if not exists(select 1 from information_schema.columns where table_name='users' and column_name='invited_by') then alter table users add column invited_by uuid references users(id) on delete set null; end if;
      if not exists(select 1 from information_schema.columns where table_name='users' and column_name='invited_at') then alter table users add column invited_at timestamptz; end if;
      if not exists(select 1 from information_schema.columns where table_name='lab_materials' and column_name='client_id') then alter table lab_materials add column client_id uuid references clients(id) on delete cascade; end if;
      if not exists(select 1 from information_schema.columns where table_name='lab_techniques' and column_name='client_id') then alter table lab_techniques add column client_id uuid references clients(id) on delete cascade; end if;
    end $$;
    create index if not exists lab_materials_client on lab_materials(client_id);
    create index if not exists lab_techniques_client on lab_techniques(client_id);
    alter table tech_packs add column if not exists verification jsonb not null default '{}';
    alter table tech_packs add column if not exists client_pack jsonb; -- the client's own tech pack (a file they made), used in place of ours: { storage, name, size, mime, at, only }
    alter table tech_packs add column if not exists locked_at timestamptz;
    alter table tech_packs add column if not exists initiated_by text not null default 'brand';
    alter table tech_packs add column if not exists submitted_at timestamptz;
    alter table tech_packs add column if not exists submitted_by uuid references users(id);
    alter table tech_packs add column if not exists source text not null default 'hub';
    alter table tech_packs add column if not exists followup_sent_at timestamptz;
    alter table tech_packs add column if not exists followup_stale_notified_at timestamptz;
    alter table tech_packs add column if not exists ai_status text;
    alter table tech_packs add column if not exists ai_error text;
    alter table tech_packs add column if not exists ai_model text;
    alter table tech_packs add column if not exists ai_completed_at timestamptz;
    alter table tech_packs add column if not exists ai_reviewed_at timestamptz;
    alter table tech_packs add column if not exists ai_reviewed_by uuid references users(id) on delete set null;
    alter table tech_packs add column if not exists translations jsonb not null default '{}';
    alter table tech_packs add column if not exists ai_attempts int not null default 0;
    alter table tech_packs add column if not exists ai_started_at timestamptz;
    alter table tech_packs add column if not exists ai_auto_retries int not null default 0;
    alter table tech_packs add column if not exists billing text;
    alter table tech_packs add column if not exists pay_draft_order_id text;
    alter table tech_packs add column if not exists pay_invoice_url text;
    -- a pack made from a client's own Design Lab line, by the client, before such packs were theirs to finish: hand it to them (still a draft)
    update tech_packs t set initiated_by='client', source='lab', billing=coalesce(t.billing,'admin') from lab_concepts c join lab_plans p on p.id=c.plan_id join users u on u.id=p.created_by
      where c.product_id=t.product_id and p.client_id=t.client_id and u.role='client' and t.initiated_by='brand' and t.published_at is null;
    alter table tech_packs add column if not exists pay_order_id text;
    alter table tech_packs add column if not exists paid_at timestamptz;
    alter table tech_packs add column if not exists ai_draft jsonb;
    alter table tech_packs add column if not exists ai_draft_at timestamptz;
    create table if not exists tech_pack_edit_stats (
      id uuid primary key default gen_random_uuid(),
      tech_pack_id uuid not null references tech_packs(id) on delete cascade,
      product_id uuid references products(id) on delete cascade,
      client_id uuid references clients(id) on delete cascade,
      stage text not null,
      version int not null default 0,
      stats jsonb not null default '{}',
      created_at timestamptz not null default now(),
      unique(tech_pack_id,stage,version)
    );
    alter table tech_packs add column if not exists pay_variant_id text;
    alter table tech_packs add column if not exists view_request jsonb; -- {views, at, by}: staff asked the client for a view the pack still lacks
    -- Every payment a client has made through the store, one row per order. Tech packs, memberships and anything else the store sold them.
    create table if not exists payments (
      id uuid primary key default gen_random_uuid(),
      client_id uuid not null references clients(id) on delete cascade,
      product_id uuid references products(id) on delete set null,
      tech_pack_id uuid references tech_packs(id) on delete set null,
      kind text not null default 'order',
      title text,
      amount_cents bigint not null,
      currency text not null default 'USD',
      shopify_order_id text,
      shopify_order_name text,
      paid_at timestamptz not null default now(),
      source text not null default 'sync',
      created_at timestamptz not null default now()
    );
    create unique index if not exists payments_order_idx on payments(shopify_order_id) where shopify_order_id is not null;
    create index if not exists payments_client_idx on payments(client_id, paid_at desc);
    create table if not exists platform_events (
      id bigserial primary key,
      at timestamptz not null default now(),
      source text not null,
      level text not null default 'error',
      message text not null,
      detail jsonb not null default '{}'
    );
    create index if not exists platform_events_at_idx on platform_events(at desc);
    create table if not exists tech_pack_checks (
      id uuid primary key default gen_random_uuid(),
      tech_pack_id uuid not null references tech_packs(id) on delete cascade,
      product_id uuid not null references products(id) on delete cascade,
      client_id uuid not null references clients(id) on delete cascade,
      pack_version int not null default 0,
      pack_updated_at timestamptz,
      trigger text not null default 'manual',
      status text not null default 'pending',
      attempts int not null default 0,
      render_status text,
      provider text,
      image_model text,
      check_model text,
      brief jsonb,
      verdict jsonb,
      score int,
      verdict_label text,
      renders jsonb not null default '[]',
      render_error text,
      error text,
      requested_by uuid,
      created_at timestamptz not null default now(),
      started_at timestamptz,
      completed_at timestamptz
    );
    alter table tech_pack_checks add column if not exists loop_id uuid;
    create table if not exists tech_pack_loops (
      id uuid primary key default gen_random_uuid(),
      tech_pack_id uuid not null references tech_packs(id) on delete cascade,
      product_id uuid not null references products(id) on delete cascade,
      client_id uuid not null references clients(id) on delete cascade,
      trigger text not null default 'build',
      status text not null default 'running',
      stage text not null default 'draft',
      events jsonb not null default '[]',
      changes jsonb not null default '[]',
      start_score int,
      final_score int,
      rounds int not null default 0,
      error text,
      requested_by uuid,
      created_at timestamptz not null default now(),
      finished_at timestamptz
    );
    create index if not exists tech_pack_loops_pack_idx on tech_pack_loops(tech_pack_id, created_at desc);
    -- A person flags one line of a tech pack and says what is wrong; the design assistant answers with a change to that line (or a reason it kept it). Every change can be undone.
    create table if not exists tech_pack_flags (
      id uuid primary key default gen_random_uuid(),
      tech_pack_id uuid not null references tech_packs(id) on delete cascade,
      product_id uuid not null references products(id) on delete cascade,
      client_id uuid not null references clients(id) on delete cascade,
      author_id uuid references users(id) on delete set null,
      author_role text not null,
      section text not null,
      row_index integer,
      sketch integer,
      target text,
      note text not null,
      say text,
      changes jsonb not null default '[]',
      outcome text not null check (outcome in ('changed','kept')),
      model text,
      undone_at timestamptz,
      created_at timestamptz not null default now()
    );
    create index if not exists tech_pack_flags_pack_idx on tech_pack_flags(tech_pack_id,created_at desc);
    create table if not exists tech_pack_models (
      id uuid primary key default gen_random_uuid(),
      tech_pack_id uuid not null references tech_packs(id) on delete cascade,
      product_id uuid not null references products(id) on delete cascade,
      client_id uuid not null references clients(id) on delete cascade,
      provider text not null,
      model text,
      task_id text,
      status text not null default 'running',
      progress int not null default 0,
      pack_version int not null default 0,
      stl_file text,
      thumb_file text,
      stl_bytes bigint,
      triangles int,
      size jsonb,
      credits int,
      error text,
      requested_by uuid,
      created_at timestamptz not null default now(),
      completed_at timestamptz
    );
    create table if not exists tech_pack_heroes (
      id uuid primary key default gen_random_uuid(),
      tech_pack_id uuid not null references tech_packs(id) on delete cascade,
      product_id uuid not null references products(id) on delete cascade,
      client_id uuid not null references clients(id) on delete cascade,
      status text not null default 'generating',
      provider text,
      model text,
      source_hash text,
      measured jsonb not null default '[]',
      candidates jsonb not null default '[]',
      chosen int not null default 0,
      trigger text not null default 'manual',
      error text,
      requested_by uuid,
      approved_by uuid,
      approved_at timestamptz,
      created_at timestamptz not null default now(),
      completed_at timestamptz
    );
    create index if not exists tech_pack_heroes_pack_idx on tech_pack_heroes(tech_pack_id, created_at desc);
    create table if not exists tech_pack_colourways (
      id uuid primary key default gen_random_uuid(),
      tech_pack_id uuid not null references tech_packs(id) on delete cascade,
      product_id uuid not null references products(id) on delete cascade,
      client_id uuid not null references clients(id) on delete cascade,
      status text not null default 'running',
      trigger text,
      requested_by uuid,
      progress jsonb not null default '{}'::jsonb,
      made int not null default 0,
      skipped jsonb not null default '[]'::jsonb,
      reference text,
      error text,
      created_at timestamptz not null default now(),
      completed_at timestamptz
    );
    create index if not exists tech_pack_colourways_pack_idx on tech_pack_colourways(tech_pack_id, created_at desc);
    -- The missing mockup views (lateral + medial, or front + back), drawn from the approved hero image: one row per run (see views.js).
    create table if not exists tech_pack_views (
      id uuid primary key default gen_random_uuid(),
      tech_pack_id uuid not null references tech_packs(id) on delete cascade,
      product_id uuid not null references products(id) on delete cascade,
      client_id uuid not null references clients(id) on delete cascade,
      hero_id uuid,
      status text not null default 'running',
      trigger text,
      requested_by uuid,
      wanted text[] not null default '{}',
      made_views text[] not null default '{}',
      skipped jsonb not null default '[]'::jsonb,
      error text,
      created_at timestamptz not null default now(),
      completed_at timestamptz
    );
    create index if not exists tech_pack_views_pack_idx on tech_pack_views(tech_pack_id, created_at desc);
    alter table tech_pack_heroes add column if not exists shared_at timestamptz;
    alter table tech_pack_heroes add column if not exists auto_approved boolean not null default false;
    alter table tech_pack_checks add column if not exists hero_id uuid;
    create index if not exists tech_pack_models_product_idx on tech_pack_models(product_id, created_at desc);
    alter table tech_pack_models add column if not exists source text not null default 'photo';
    alter table tech_pack_models add column if not exists source_check_id uuid;
    alter table tech_pack_models add column if not exists source_score int;
    alter table tech_pack_models add column if not exists forced boolean not null default false;
    alter table tech_pack_loops add column if not exists final_check_id uuid;
    alter table tech_pack_loops add column if not exists outcome text;
    create index if not exists tech_pack_checks_product_idx on tech_pack_checks(product_id, created_at desc);
    -- one check per submission of a given state of the pack: resubmitting after edits checks again, submitting twice unchanged does not
    drop index if exists tech_pack_checks_submit_once;
    create unique index if not exists tech_pack_checks_submit_state on tech_pack_checks(tech_pack_id, pack_version, pack_updated_at) where trigger='submit';
    create table if not exists app_settings (key text primary key, value jsonb not null, updated_at timestamptz not null default now());
    -- briefs from the website form held as fake prospects (src/intake-screen.js): kept to look over, and let in if one was real
    create table if not exists intake_screened (
      id uuid primary key default gen_random_uuid(),
      created_at timestamptz not null default now(),
      data jsonb not null,
      score integer not null default 0,
      reasons text[] not null default '{}',
      ip text,
      released_at timestamptz,
      client_id uuid references clients(id) on delete set null
    );
    create index if not exists intake_screened_open_idx on intake_screened (created_at desc) where released_at is null;
    create table if not exists signin_attempts (
      email text primary key,
      client_id uuid references clients(id) on delete cascade,
      kind text not null default 'unknown',
      attempts int not null default 1,
      first_at timestamptz not null default now(),
      last_at timestamptz not null default now(),
      alerted_at timestamptz
    );
    create table if not exists nurture_sends (
      client_id uuid not null references clients(id) on delete cascade,
      step text not null,
      status text not null default 'sent',
      sent_at timestamptz not null default now(),
      primary key(client_id, step)
    );
    create table if not exists tech_pack_shares (
      id uuid primary key default gen_random_uuid(),
      tech_pack_id uuid not null references tech_packs(id) on delete cascade,
      token_hash text unique not null,
      label text not null,
      email text,
      created_by uuid references users(id),
      expires_at timestamptz,
      revoked_at timestamptz,
      last_viewed_at timestamptz,
      view_count integer not null default 0,
      created_at timestamptz not null default now()
    );
    create index if not exists tech_pack_shares_pack_idx on tech_pack_shares(tech_pack_id,created_at desc);
    alter table tech_pack_shares add column if not exists kind text not null default 'review';
    alter table tech_pack_shares add column if not exists include_model boolean not null default false;
    alter table tech_pack_shares add column if not exists supplier_id uuid references suppliers(id) on delete set null;
    alter table tech_pack_shares add column if not exists assigned boolean not null default false;
    alter table tech_pack_shares add column if not exists waived_at timestamptz;
    alter table tech_pack_shares add column if not exists referral boolean not null default false;
    -- An open invite for a pack: one code on a printed sheet or a booth card. A factory that scans it gives its details and gets a quotation link of its own.
    create table if not exists tech_pack_invites (
      id uuid primary key default gen_random_uuid(),
      tech_pack_id uuid not null references tech_packs(id) on delete cascade,
      code_hash text unique not null,
      created_by uuid references users(id) on delete set null,
      expires_at timestamptz,
      revoked_at timestamptz,
      max_uses integer not null default 30,
      uses integer not null default 0,
      created_at timestamptz not null default now()
    );
    create index if not exists tech_pack_invites_pack_idx on tech_pack_invites(tech_pack_id, created_at desc);
    alter table tech_pack_shares add column if not exists invite_id uuid references tech_pack_invites(id) on delete set null;
    create unique index if not exists tech_pack_shares_referral_idx on tech_pack_shares(tech_pack_id,supplier_id) where referral;
    alter table suppliers add column if not exists page_epoch integer not null default 0;
    alter table suppliers add column if not exists page_hash text;
    create unique index if not exists suppliers_page_hash_idx on suppliers(page_hash) where page_hash is not null;
    create table if not exists factory_quotes (
      id uuid primary key default gen_random_uuid(),
      share_id uuid unique not null references tech_pack_shares(id) on delete cascade,
      tech_pack_id uuid not null references tech_packs(id) on delete cascade,
      version integer not null,
      company text, contact_name text, email text, wechat text, phone text,
      currency text not null default 'USD',
      tiers jsonb not null default '[]',
      moq integer, sample_cost numeric(14,2), sample_days integer, lead_days integer, tooling numeric(14,2),
      incoterm text, payment_terms text, valid_until date, notes text,
      history jsonb not null default '[]',
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );
    create index if not exists factory_quotes_pack_idx on factory_quotes(tech_pack_id, updated_at desc);
    create table if not exists lab_cost_samples ( -- a factory's quote beside the engine's estimate for that assembly, to calibrate the estimates (src/lab-cost-calibration.js)
      quote_id uuid primary key references factory_quotes(id) on delete cascade,
      concept_id uuid references lab_concepts(id) on delete set null,
      kind text not null,
      sample jsonb not null,
      updated_at timestamptz not null default now()
    );
    create table if not exists lab_benchmark_runs ( -- the engineering measured against known products (src/lab-benchmark.js)
      id uuid primary key default gen_random_uuid(),
      status text not null default 'running',
      started_by uuid references users(id) on delete set null,
      judges text[] not null default '{}',
      items jsonb not null default '[]',
      summary jsonb,
      error text,
      started_at timestamptz not null default now(),
      finished_at timestamptz
    );
    create table if not exists lab_image_trials ( -- a new image model beside the one in use: one row a picture drawn by both (src/image-trial.js,
      -- src/lab-image-trial-routes.js). a is the model in use, b the model on trial; the team's pick is 'a', 'b' or 'same'
      id uuid primary key default gen_random_uuid(),
      job text not null default 'Picture',
      kind text not null default 'edit',
      prompt text not null default '',
      refs integer not null default 0,
      size text not null default '',
      a_by text not null default '',
      a_model text not null default '',
      a_ms integer not null default 0,
      a_jpeg bytea not null,
      b_model text not null default '',
      b_ms integer not null default 0,
      b_jpeg bytea,
      b_error text not null default '',
      pick text,
      picked_by uuid references users(id) on delete set null,
      picked_at timestamptz,
      created_at timestamptz not null default now()
    );
    create index if not exists lab_image_trials_at on lab_image_trials(created_at desc);
    create table if not exists lab_trip_events ( -- what the flats and the picture lose between them in real use (src/lab-trip-routes.js): a picture
      -- drawn from the flats and checked ('check', insist: what a Draw it again asked for), a picture read into flats ('read'), and what was
      -- taken off the flats by hand after that read ('correction'); ref ties a read and its correction to the picture read
      id bigserial primary key,
      concept_id uuid references lab_concepts(id) on delete set null,
      kind text not null,
      ref text,
      style text,
      template text,
      kept text[] not null default '{}',
      missing text[] not null default '{}',
      unsure text[] not null default '{}',
      insist text[] not null default '{}',
      labels jsonb not null default '{}',
      details jsonb,
      created_by uuid references users(id) on delete set null,
      created_at timestamptz not null default now()
    );
    create index if not exists lab_trip_events_at on lab_trip_events(created_at desc);
    create unique index if not exists lab_trip_events_once on lab_trip_events(concept_id, kind, ref) where kind in ('read', 'correction');
    -- A conversation between Future Basics and a factory about one pack, one thread per factory link. The client never sees it.
    create table if not exists factory_messages (
      id uuid primary key default gen_random_uuid(),
      share_id uuid not null references tech_pack_shares(id) on delete cascade,
      tech_pack_id uuid not null references tech_packs(id) on delete cascade,
      author_role text not null check (author_role in ('admin','factory')),
      author_id uuid references users(id) on delete set null,
      author_name text,
      body text not null,
      staff_read_at timestamptz,
      factory_read_at timestamptz,
      created_at timestamptz not null default now()
    );
    create index if not exists factory_messages_share_idx on factory_messages(share_id, created_at);
    alter table factory_messages add column if not exists callout_key text;   -- 'sketchId:n' when the message is about one callout
    alter table factory_messages add column if not exists callout_label text; -- its name when it was written, so it still reads after the pack changes
    alter table factory_messages add column if not exists resolved_at timestamptz;
    alter table factory_quotes add column if not exists entered_by uuid references users(id) on delete set null;
    -- Every published version, kept with its signatures: publishing v2 no longer erases what was signed on v1. Factory links serve the
    -- latest version the client approved; quotes and production runs record the version they were based on.
    -- Factories that signed up at a trade fair (or anywhere): each gets a referral code. Buyers who start a tech pack through
    -- the factory's link (/start?ref=f-CODE) carry the factory on their room's acquisition, so the console can show who sent them.
    create table if not exists partners (
      id uuid primary key default gen_random_uuid(),
      code text unique not null,
      kind text not null default 'factory',
      company text not null,
      contact_name text,
      email text,
      wechat text,
      phone text,
      city text,
      makes text,
      source text,
      lang text,
      notes text,
      created_at timestamptz not null default now()
    );
    alter table partners add column if not exists job_title text;
    alter table partners add column if not exists website text;
    alter table partners add column if not exists moq_note text;
    alter table partners add column if not exists rating integer;
    alter table partners add column if not exists supplier_id uuid references suppliers(id) on delete set null;
    alter table partners add column if not exists created_by uuid references users(id) on delete set null;
    alter table partners add column if not exists updated_at timestamptz not null default now();
    -- what a factory makes and where it is (the Factories page and its map): product types and skills from src/factories.js, a pin worked out from the place or set by hand
    alter table suppliers add column if not exists city text;
    alter table suppliers add column if not exists website text;
    alter table suppliers add column if not exists product_types text[] not null default '{}';
    alter table suppliers add column if not exists skills text[] not null default '{}';
    alter table suppliers add column if not exists lat numeric(8,4);
    alter table suppliers add column if not exists lng numeric(8,4);
    alter table suppliers add column if not exists geo_manual boolean not null default false;
    create sequence if not exists style_number_seq;
    -- each time a published pack is sent to Shopify as a product: what was done, and the prices sent (so a re-export can tell a price the pack moved from one the merchant moved)
    -- the builds showcase: what Future Basics has built, who may see it, and who looked (see src/builds.js)
    create table if not exists builds (
      id uuid primary key default gen_random_uuid(),
      slug text unique not null,
      name text not null,
      tagline text not null default '',
      sector text not null default '',
      status text not null default 'concept' check (status in ('live','concept','in-progress','archived')),
      visibility text not null default 'hidden' check (visibility in ('listed','invite','hidden')),
      hosting text not null default 'other',
      live_url text not null default '',
      repo_url text not null default '',
      stack text[] not null default '{}',
      summary text not null default '',
      highlights jsonb not null default '[]'::jsonb,
      media jsonb not null default '{}'::jsonb,
      sort_order integer not null default 100,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );
    alter table builds add column if not exists links jsonb not null default '[]'::jsonb; -- extra things to see on a build: walkthroughs, demos, drawings
    -- the Sales OS: who we are talking to, what we might sell them, what happened, and what to do next (see src/sales.js)
    create table if not exists sales_companies (
      id uuid primary key default gen_random_uuid(),
      name text not null,
      website text not null default '',
      notes text not null default '',
      created_at timestamptz not null default now()
    );
    create unique index if not exists sales_companies_name_idx on sales_companies (lower(name));
    create table if not exists sales_contacts (
      id uuid primary key default gen_random_uuid(),
      name text not null default '',
      email text,
      phone text not null default '',
      title text not null default '',
      company_id uuid references sales_companies(id) on delete set null,
      source text not null default 'manual',
      tags text[] not null default '{}',
      notes text not null default '',
      email_ok boolean not null default true,
      unsubscribed_at timestamptz,
      client_id uuid references clients(id) on delete set null,
      last_activity_at timestamptz not null default now(),
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );
    create unique index if not exists sales_contacts_email_idx on sales_contacts (lower(email)) where email is not null;
    create table if not exists sales_deals (
      id uuid primary key default gen_random_uuid(),
      contact_id uuid references sales_contacts(id) on delete set null,
      company_id uuid references sales_companies(id) on delete set null,
      title text not null,
      stage text not null default 'new' check (stage in ('new','contacted','meeting','proposal','won','lost')),
      value_cents bigint not null default 0,
      expected_close date,
      source text not null default 'manual',
      lost_reason text not null default '',
      last_activity_at timestamptz not null default now(),
      closed_at timestamptz,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );
    -- who owns the account (the person who won it, unless someone else takes it) and the project a won deal started
    alter table sales_deals add column if not exists owner_id uuid references users(id) on delete set null;
    alter table sales_deals add column if not exists project_id uuid references projects(id) on delete set null;
    alter table clients add column if not exists owner_id uuid references users(id) on delete set null;
    create index if not exists sales_deals_stage_idx on sales_deals (stage, updated_at desc);
    create index if not exists sales_deals_contact_idx on sales_deals (contact_id);
    create table if not exists sales_activities (
      id uuid primary key default gen_random_uuid(),
      contact_id uuid not null references sales_contacts(id) on delete cascade,
      deal_id uuid references sales_deals(id) on delete set null,
      kind text not null check (kind in ('note','call','meeting','email_in','email_out','stage','showcase_view','showcase_demo','task','system')),
      text text not null default '',
      meta jsonb not null default '{}'::jsonb,
      actor_id uuid references users(id) on delete set null,
      created_at timestamptz not null default now()
    );
    create index if not exists sales_activities_contact_idx on sales_activities (contact_id, created_at desc);
    create index if not exists sales_activities_recent_idx on sales_activities (created_at desc);
    create table if not exists sales_tasks (
      id uuid primary key default gen_random_uuid(),
      contact_id uuid references sales_contacts(id) on delete cascade,
      deal_id uuid references sales_deals(id) on delete cascade,
      title text not null,
      due_at timestamptz,
      done_at timestamptz,
      created_by uuid references users(id) on delete set null,
      created_at timestamptz not null default now()
    );
    create index if not exists sales_tasks_open_idx on sales_tasks (due_at) where done_at is null;
    -- keeping the showcase current: where the build's code lives (repo_url is the GitHub address; repo_path a folder inside it), when it last changed, and what is new (see src/builds-sync.js)
    alter table builds add column if not exists repo_path text not null default '';
    alter table builds add column if not exists auto_publish boolean not null default false;
    alter table builds add column if not exists last_change_at timestamptz;
    alter table builds add column if not exists sync_cursor timestamptz;
    alter table builds add column if not exists synced_at timestamptz;
    alter table builds add column if not exists sync_error text not null default '';
    create table if not exists build_updates (
      id uuid primary key default gen_random_uuid(),
      build_id uuid not null references builds(id) on delete cascade,
      ref text not null,
      source text not null default 'github' check (source in ('github','manual')),
      raw_title text not null default '',
      text text not null default '',
      url text not null default '',
      status text not null default 'new' check (status in ('new','published','dismissed')),
      happened_at timestamptz not null default now(),
      created_at timestamptz not null default now(),
      published_at timestamptz,
      unique (build_id, ref)
    );
    create index if not exists build_updates_build_idx on build_updates(build_id, status, happened_at desc);
    create table if not exists sales_segments (
      id uuid primary key default gen_random_uuid(),
      name text not null,
      filter jsonb not null default '{}'::jsonb,
      position integer not null default 100,
      created_at timestamptz not null default now()
    );
    create index if not exists sales_contacts_tags_idx on sales_contacts using gin (tags);
    -- Sales email (see src/sales-email.js): every message sent and received, the templates, and who must not be emailed
    create table if not exists sales_emails (
      id uuid primary key default gen_random_uuid(),
      contact_id uuid references sales_contacts(id) on delete cascade,
      direction text not null check (direction in ('out','in')),
      subject text not null default '',
      body_text text not null default '',
      body_html text not null default '',
      from_address text not null default '',
      to_address text not null default '',
      status text not null default 'sending' check (status in ('sending','sent','delivered','bounced','complained','failed','received')),
      error text not null default '',
      resend_id text,
      sent_by uuid references users(id) on delete set null,
      created_at timestamptz not null default now()
    );
    create unique index if not exists sales_emails_resend_idx on sales_emails (direction, resend_id) where resend_id is not null;
    create index if not exists sales_emails_contact_idx on sales_emails (contact_id, created_at desc);
    create index if not exists sales_emails_day_idx on sales_emails (created_at) where direction = 'out';
    create table if not exists sales_templates (
      id uuid primary key default gen_random_uuid(),
      name text not null,
      subject text not null default '',
      body text not null default '',
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );
    create table if not exists sales_suppressions (
      email text primary key,
      reason text not null check (reason in ('unsubscribed','bounced','complained','manual')),
      detail text not null default '',
      created_at timestamptz not null default now()
    );
    -- Sales automations (see src/sales-automations.js): a trigger and steps, run once per contact, with a log of what each step did
    create table if not exists sales_automations (
      id uuid primary key default gen_random_uuid(),
      name text not null,
      enabled boolean not null default false,
      trigger jsonb not null,
      steps jsonb not null default '[]'::jsonb,
      stop_on_reply boolean not null default true,
      reenter_days integer,
      note text not null default '',
      position integer not null default 100,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );
    create table if not exists sales_runs (
      id uuid primary key default gen_random_uuid(),
      automation_id uuid not null references sales_automations(id) on delete cascade,
      contact_id uuid not null references sales_contacts(id) on delete cascade,
      deal_id uuid references sales_deals(id) on delete set null,
      status text not null default 'active' check (status in ('active','done','stopped')),
      step integer not null default 0,
      next_at timestamptz not null default now(),
      stop_reason text not null default '',
      context jsonb not null default '{}'::jsonb,
      started_at timestamptz not null default now(),
      finished_at timestamptz
    );
    create unique index if not exists sales_runs_one_active_idx on sales_runs(automation_id, contact_id) where status = 'active';
    create index if not exists sales_runs_due_idx on sales_runs(next_at) where status = 'active';
    create index if not exists sales_runs_contact_idx on sales_runs(contact_id, started_at desc);
    create table if not exists sales_run_log (
      id uuid primary key default gen_random_uuid(),
      run_id uuid not null references sales_runs(id) on delete cascade,
      step integer not null,
      kind text not null,
      outcome text not null check (outcome in ('done','skipped','failed')),
      detail text not null default '',
      created_at timestamptz not null default now(),
      unique (run_id, step)
    );
    -- Chat (see src/chat-routes.js): a visitor's conversation with the assistant and then a person, linked to the CRM contact once we know who they are
    alter table sales_activities drop constraint if exists sales_activities_kind_check;
    alter table sales_activities add constraint sales_activities_kind_check check (kind in ('note','call','meeting','email_in','email_out','chat_in','chat_out','stage','showcase_view','showcase_demo','task','system'));
    create table if not exists chat_conversations (
      id uuid primary key default gen_random_uuid(),
      token_hash text not null unique,
      contact_id uuid references sales_contacts(id) on delete set null,
      visitor_name text not null default '',
      visitor_email text not null default '',
      email_verified boolean not null default false,
      source text not null default 'site',
      page text not null default '',
      looking_at text not null default '',
      status text not null default 'bot' check (status in ('bot','waiting','person','closed')),
      handoff_reason text not null default '',
      assigned_to uuid references users(id) on delete set null,
      bot_replies integer not null default 0,
      unread_staff integer not null default 0,
      visitor_seen_at timestamptz,
      last_message_at timestamptz not null default now(),
      ip_hash text not null default '',
      created_at timestamptz not null default now(),
      closed_at timestamptz
    );
    alter table chat_conversations add column if not exists email_verified boolean not null default false;
    create index if not exists chat_conversations_status_idx on chat_conversations(status, last_message_at desc);
    create index if not exists chat_conversations_contact_idx on chat_conversations(contact_id);
    create table if not exists chat_messages (
      id uuid primary key default gen_random_uuid(),
      conversation_id uuid not null references chat_conversations(id) on delete cascade,
      author text not null check (author in ('visitor','assistant','staff','system')),
      author_name text not null default '',
      staff_id uuid references users(id) on delete set null,
      body text not null,
      created_at timestamptz not null default now()
    );
    create index if not exists chat_messages_conv_idx on chat_messages(conversation_id, created_at);
    -- Sales intelligence (see src/intel*.js): what is being said out there that we could help with. A watch is something we listen to, a signal is one public post or story it found,
    -- events are everything staff then do about it (the record the KPIs are made from), usage is what the AI calls cost.
    create table if not exists intel_watches (
      id uuid primary key default gen_random_uuid(),
      name text not null,
      kind text not null check (kind in ('reddit','hn','news','web','x','discord')),
      query text not null default '',
      service_line text not null default 'any' check (service_line in ('any','ai','apps','product')),
      enabled boolean not null default true,
      cursor text not null default '',
      last_run_at timestamptz,
      last_status text not null default '',
      last_error text not null default '',
      last_found integer not null default 0,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );
    create table if not exists intel_signals (
      id uuid primary key default gen_random_uuid(),
      watch_id uuid references intel_watches(id) on delete set null,
      source text not null,
      external_id text not null,
      url text not null default '',
      author text not null default '',
      title text not null default '',
      body text not null default '',
      posted_at timestamptz,
      found_at timestamptz not null default now(),
      status text not null default 'new' check (status in ('new','reviewing','actioned','replied','meeting','won','lost','dismissed')),
      owner_id uuid references users(id) on delete set null,
      claimed_at timestamptz,
      first_action_at timestamptz,
      scored_at timestamptz,
      relevant boolean,
      service_line text,
      intent text,
      fit integer,
      urgency integer,
      score integer,
      summary text not null default '',
      why_now text not null default '',
      angle text not null default '',
      draft text not null default '',
      draft_channel text not null default '',
      risks text not null default '',
      model text not null default '',
      dismiss_reason text not null default '',
      contact_id uuid references sales_contacts(id) on delete set null,
      deal_id uuid references sales_deals(id) on delete set null,
      unique (source, external_id)
    );
    create index if not exists intel_signals_status_idx on intel_signals (status, score desc nulls last, found_at desc);
    create index if not exists intel_signals_unscored_idx on intel_signals (found_at desc) where scored_at is null;
    -- Opportunities for a client's room (see src/intel-room.js): the same listening as sales intelligence, on the room's own searches, read
    -- for the room's own services. Kept apart from Future Basics' feed: a room sees only its own, and staff intelligence never sees these.
    create table if not exists intel_rooms (
      client_id uuid primary key references clients(id) on delete cascade,
      enabled boolean not null default false,
      services text not null default '',
      updated_by uuid references users(id) on delete set null,
      updated_at timestamptz not null default now()
    );
    create table if not exists intel_room_watches (
      id uuid primary key default gen_random_uuid(),
      client_id uuid not null references clients(id) on delete cascade,
      name text not null,
      kind text not null check (kind in ('reddit','hn','news','web','x','discord')),
      query text not null default '',
      enabled boolean not null default true,
      cursor text not null default '',
      last_run_at timestamptz,
      last_status text not null default '',
      last_error text not null default '',
      last_found integer not null default 0,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );
    create index if not exists intel_room_watches_client_idx on intel_room_watches (client_id);
    create table if not exists intel_room_signals (
      id uuid primary key default gen_random_uuid(),
      client_id uuid not null references clients(id) on delete cascade,
      watch_id uuid references intel_room_watches(id) on delete set null,
      source text not null,
      external_id text not null,
      url text not null default '',
      author text not null default '',
      title text not null default '',
      body text not null default '',
      posted_at timestamptz,
      found_at timestamptz not null default now(),
      status text not null default 'new' check (status in ('new','saved','contacted','won','dismissed')),
      acted_by uuid references users(id) on delete set null,
      acted_at timestamptz,
      scored_at timestamptz,
      relevant boolean,
      intent text,
      fit integer,
      urgency integer,
      score integer,
      summary text not null default '',
      why_now text not null default '',
      angle text not null default '',
      draft text not null default '',
      draft_channel text not null default '',
      risks text not null default '',
      model text not null default '',
      unique (client_id, source, external_id)
    );
    create index if not exists intel_room_signals_list_idx on intel_room_signals (client_id, status, score desc nulls last, found_at desc);
    create table if not exists intel_events (
      id uuid primary key default gen_random_uuid(),
      signal_id uuid not null references intel_signals(id) on delete cascade,
      actor_id uuid references users(id) on delete set null,
      kind text not null,
      channel text not null default '',
      note text not null default '',
      value_cents bigint,
      at timestamptz not null default now()
    );
    create index if not exists intel_events_signal_idx on intel_events (signal_id, at);
    create index if not exists intel_events_at_idx on intel_events (kind, at desc);
    create table if not exists intel_usage (
      id uuid primary key default gen_random_uuid(),
      at timestamptz not null default now(),
      provider text not null,
      model text not null default '',
      task text not null,
      input_tokens integer not null default 0,
      output_tokens integer not null default 0,
      cost_cents numeric(10,3) not null default 0
    );
    create index if not exists intel_usage_at_idx on intel_usage (at desc);
    -- Press comms (see src/press.js): releases and pitches, who each was sent to, and the coverage that came of it. The media list is contacts tagged press.
    create table if not exists press_items (
      id uuid primary key default gen_random_uuid(),
      title text not null,
      kind text not null default 'pitch' check (kind in ('release','pitch','announcement')),
      build_id uuid references builds(id) on delete set null,
      subject text not null default '',
      body text not null default '',
      audience text not null default '',
      status text not null default 'draft' check (status in ('draft','ready','archived')),
      created_by uuid references users(id) on delete set null,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );
    create table if not exists press_sends (
      id uuid primary key default gen_random_uuid(),
      item_id uuid not null references press_items(id) on delete cascade,
      contact_id uuid not null references sales_contacts(id) on delete cascade,
      email_id uuid references sales_emails(id) on delete set null,
      sent_by uuid references users(id) on delete set null,
      sent_at timestamptz not null default now(),
      unique (item_id, contact_id)
    );
    create index if not exists press_sends_sent_idx on press_sends(sent_at);
    create table if not exists press_coverage (
      id uuid primary key default gen_random_uuid(),
      item_id uuid references press_items(id) on delete set null,
      contact_id uuid references sales_contacts(id) on delete set null,
      outlet text not null,
      title text not null default '',
      url text not null default '',
      published_on date,
      note text not null default '',
      created_by uuid references users(id) on delete set null,
      created_at timestamptz not null default now()
    );
    -- The opportunity finder (see src/sales-opportunities.js): what staff have made a task of, snoozed or hidden, and until when
    create table if not exists sales_opportunity_state (
      key text primary key,
      state text not null check (state in ('done','snoozed','dismissed')),
      until timestamptz not null,
      actor_id uuid references users(id) on delete set null,
      at timestamptz not null default now()
    );
    create table if not exists build_invites (
      id uuid primary key default gen_random_uuid(),
      email text not null,
      build_id uuid references builds(id) on delete cascade,
      invited_by uuid references users(id) on delete set null,
      note text,
      expires_at timestamptz not null,
      revoked_at timestamptz,
      created_at timestamptz not null default now(),
      first_seen_at timestamptz,
      last_seen_at timestamptz
    );
    create index if not exists build_invites_email_idx on build_invites(lower(email));
    create table if not exists build_views (
      id bigserial primary key,
      email text not null,
      build_id uuid not null references builds(id) on delete cascade,
      kind text not null check (kind in ('open','demo')),
      ua text,
      created_at timestamptz not null default now()
    );
    create index if not exists build_views_build_idx on build_views(build_id, created_at desc);
    create index if not exists build_views_email_idx on build_views(lower(email), created_at desc);
    -- sites and prototypes pushed into a client's room from the showcase (or any link), and the notes the room sends back (src/room-sites-routes.js)
    create table if not exists room_sites (
      id uuid primary key default gen_random_uuid(),
      client_id uuid not null references clients(id) on delete cascade,
      build_id uuid references builds(id) on delete cascade,
      name text not null default '',
      url text not null default '',
      note text not null default '',
      added_by uuid references users(id) on delete set null,
      created_at timestamptz not null default now(),
      removed_at timestamptz
    );
    create unique index if not exists room_sites_build_idx on room_sites(client_id, build_id) where removed_at is null and build_id is not null;
    create index if not exists room_sites_client_idx on room_sites(client_id) where removed_at is null;
    create table if not exists room_site_feedback (
      id uuid primary key default gen_random_uuid(),
      site_id uuid not null references room_sites(id) on delete cascade,
      client_id uuid not null references clients(id) on delete cascade,
      user_id uuid references users(id) on delete set null,
      author_name text not null default '',
      body text not null,
      created_at timestamptz not null default now()
    );
    create index if not exists room_site_feedback_site_idx on room_site_feedback(site_id, created_at desc);
    -- what Open goes to when it is not the build's own address (the prototype, a staging store) and how to get in; and the project the site is filed under
    alter table room_sites add column if not exists access_note text not null default '';
    alter table room_sites add column if not exists project_id uuid references projects(id) on delete set null;
    -- a site's card: what it runs on and how it answered at the last look (src/site-peek.js), and its picture (staff's upload, else the site's share image)
    alter table room_sites add column if not exists facts jsonb not null default '{}'::jsonb;
    alter table room_sites add column if not exists facts_at timestamptz;
    -- order quotes: several of a room's products in one quote, sent to the client, tracked as a deal, paid through a Shopify draft order (src/order-quote-routes.js)
    create table if not exists order_quotes (
      id uuid primary key default gen_random_uuid(),
      client_id uuid not null references clients(id) on delete cascade,
      project_id uuid references projects(id) on delete set null,
      request_id uuid references requests(id) on delete set null,
      number text not null unique,
      title text,
      status text not null default 'draft' check (status in ('draft','sent','accepted','changes')),
      version integer not null default 1,
      lines jsonb not null default '[]'::jsonb,
      extras jsonb not null default '[]'::jsonb,
      subtotal_cents bigint not null default 0,
      total_cents bigint not null default 0,
      cost_cents bigint,
      margin_pct numeric(6,1),
      currency text not null default 'USD',
      notes text not null default '',
      valid_until date,
      deal_id uuid references sales_deals(id) on delete set null,
      sent_at timestamptz, accepted_at timestamptz, accepted_by uuid references users(id) on delete set null, declined_at timestamptz, reply text,
      shopify_draft_order_id text, shopify_draft_order_name text, pay_url text, pay_error text,
      created_by uuid references users(id) on delete set null,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );
    -- the invoice an accepted quote becomes: other lines comped ({comped: [their place]}) and a discount ({discount: {label, cents}}) (src/order-quotes.js invoiceOf)
    alter table order_quotes add column if not exists invoice_adjust jsonb;
    -- how the client signed when they accepted: { name, at, ip, ua, ink } (ink: a signature_marks id, the signature drawn with a finger in the hub)
    alter table order_quotes add column if not exists accepted_signature jsonb;
    create index if not exists order_quotes_client_idx on order_quotes (client_id, created_at desc);
    -- price ladders: a set of quantity price tiers saved once (a tee at 50/100/250/500, say) and put on any product (src/product-sheet-routes.js)
    create table if not exists price_ladders (
      id uuid primary key default gen_random_uuid(),
      name text not null,
      kind text,
      tiers jsonb not null default '[]'::jsonb,
      created_by uuid references users(id) on delete set null,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );
    create unique index if not exists price_ladders_name_idx on price_ladders (lower(name));
    -- when each staff member last opened a client's room (or a project in it): their client list leads with the rooms they are working in
    create table if not exists staff_room_opens (
      user_id uuid not null references users(id) on delete cascade,
      client_id uuid not null references clients(id) on delete cascade,
      opened_at timestamptz not null default now(),
      primary key (user_id, client_id)
    );
    create table if not exists room_site_covers (
      site_id uuid primary key references room_sites(id) on delete cascade,
      source text not null default 'og' check (source in ('og','upload')),
      mime text not null,
      body bytea not null,
      updated_at timestamptz not null default now()
    );
    -- pictures kept out of the pack JSON, once each, keyed by the hash of their bytes (see src/pack-blobs.js)
    create table if not exists pack_blobs (
      hash text primary key,
      mime text not null,
      kind text not null default 'bin',
      bytes bytea not null,
      size integer not null,
      created_at timestamptz not null default now()
    );
    -- when a write last used the picture; the sweep only takes pictures nobody has used for a week (a picture already here starts its week now)
    alter table pack_blobs add column if not exists seen_at timestamptz not null default now();
    create index if not exists pack_blobs_seen on pack_blobs (seen_at);
    -- pictures the sweep took, kept a month so a mistake can be put back (a read that misses one restores it by itself)
    create table if not exists pack_blobs_trash (
      hash text primary key,
      mime text not null,
      kind text not null default 'bin',
      bytes bytea not null,
      size integer not null,
      created_at timestamptz not null,
      trashed_at timestamptz not null default now()
    );
    create table if not exists shopify_exports (
      id uuid primary key default gen_random_uuid(),
      product_id uuid not null references products(id) on delete cascade,
      tech_pack_id uuid not null references tech_packs(id) on delete cascade,
      version integer not null,
      mode text not null check (mode in ('create','update')),
      shopify_product_id text not null,
      report jsonb not null default '{}'::jsonb,
      last_prices jsonb not null default '{}'::jsonb,
      exported_by uuid references users(id) on delete set null,
      created_at timestamptz not null default now()
    );
    create index if not exists shopify_exports_product_idx on shopify_exports(product_id, created_at desc);
    -- A customer's own Shopify store, connected from their hub. The access token is sealed (AES-256-GCM) before it is stored.
    create table if not exists client_shopify_stores (
      id uuid primary key default gen_random_uuid(),
      client_id uuid not null references clients(id) on delete cascade,
      shop text not null,
      shop_name text,
      currency text,
      token_sealed text,
      scope text,
      status text not null default 'connected' check (status in ('connected','needs-reconnect','removed')),
      connected_by uuid references users(id) on delete set null,
      webhook_ok boolean not null default false,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );
    create unique index if not exists client_shopify_stores_live_idx on client_shopify_stores(client_id, shop) where status <> 'removed';
    -- one row per install attempt: random state, who started it, for which shop; used once, expires
    create table if not exists shopify_oauth_states (
      state text primary key,
      client_id uuid not null references clients(id) on delete cascade,
      user_id uuid references users(id) on delete set null,
      shop text not null,
      expires_at timestamptz not null,
      used_at timestamptz,
      created_at timestamptz not null default now()
    );
    alter table shopify_exports add column if not exists store_id uuid references client_shopify_stores(id) on delete set null;
    -- staff who connect a store for a room are sent back to the room in the console
    alter table shopify_oauth_states add column if not exists back_to text;
    -- which product in a client's store a hub product is, and the wholesale price last sent to it (src/store-prices.js)
    create table if not exists product_store_links (
      product_id uuid not null references products(id) on delete cascade,
      store_id uuid not null references client_shopify_stores(id) on delete cascade,
      shopify_product_id text not null,
      tier_quantity integer,
      price_cents integer,
      pushed_at timestamptz,
      pushed_by uuid references users(id) on delete set null,
      primary key (product_id, store_id)
    );
    -- a price tier's shipping, duties and tariffs per unit, passed on at cost on top of wholesale: the client pays wholesale plus this (the landed price)
    alter table price_tiers add column if not exists duties_cents integer not null default 0;
    -- worked out from the factory cost and the product's customs data (src/customs.js) instead of typed by hand
    alter table price_tiers add column if not exists duties_auto boolean not null default false;
    -- a product's customs data: HS and HTS code, where it is made, duty rates and packed weight, proposed by the assistant or set by staff (src/customs.js).
    -- Its own table, never on products: client pages send product rows, and the rates with the shipping, duties and tariffs would give away our factory cost.
    create table if not exists product_customs (product_id uuid primary key references products(id) on delete cascade, data jsonb not null, updated_at timestamptz not null default now());
    -- an order quote's delivery terms: FOB (the wholesale price; the client ships and pays duties) or DDP (the landed price, delivered duties paid)
    alter table order_quotes add column if not exists terms text not null default 'FOB';
    -- ordering windows in a store the hub hosts: every product is made only once its minimum run is ordered across all orders (src/store-runs.js)
    create table if not exists store_runs (
      id uuid primary key default gen_random_uuid(),
      client_id uuid not null references clients(id) on delete cascade,
      store_id uuid not null references client_shopify_stores(id) on delete cascade,
      project_id uuid references projects(id) on delete set null,
      title text not null,
      opens_at timestamptz not null,
      closes_at timestamptz not null,
      closed_at timestamptz,
      totals jsonb,
      created_by uuid references users(id) on delete set null,
      created_at timestamptz not null default now()
    );
    create index if not exists store_runs_client on store_runs(client_id, opens_at desc);
    -- what staff chose for a product that came up short when a window closed: make it and invoice the client, or cancel and refund
    create table if not exists store_run_decisions (
      run_id uuid not null references store_runs(id) on delete cascade,
      shopify_product_id text not null,
      title text not null,
      decision text not null check (decision in ('make','cancel')),
      units integer not null,
      minimum integer not null,
      short integer not null,
      money_invoice_id uuid,
      refunds jsonb not null default '[]'::jsonb,
      error text,
      decided_by uuid references users(id) on delete set null,
      decided_at timestamptz not null default now(),
      primary key (run_id, shopify_product_id)
    );
    -- Software development in a client's room (see src/software.js): a project is a product project or a software project, and a software project is tied to a build
    alter table projects add column if not exists kind text not null default 'product';
    alter table projects add column if not exists build_id uuid references builds(id) on delete set null;
    alter table projects add column if not exists stage text;
    create index if not exists projects_build_idx on projects(build_id) where build_id is not null;
    -- Where a client sells (see src/commerce.js): their preference, the products a build sells, the Square or Wix connection, and what was pushed
    alter table clients add column if not exists commerce_platform text not null default '';
    alter table builds add column if not exists catalog jsonb not null default '[]'::jsonb;
    create table if not exists client_commerce_connections (
      id uuid primary key default gen_random_uuid(),
      client_id uuid not null references clients(id) on delete cascade,
      platform text not null check (platform in ('square','wix')),
      secret_sealed text not null,
      meta jsonb not null default '{}'::jsonb,
      status text not null default 'connected',
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now(),
      unique (client_id, platform)
    );
    -- a Shopify store key for sending a theme (an app made in the client's own store with the themes permission): sealed like the Square and Wix ones
    alter table client_commerce_connections drop constraint if exists client_commerce_connections_platform_check;
    alter table client_commerce_connections add constraint client_commerce_connections_platform_check check (platform in ('square','wix','shopify-theme'));
    create table if not exists build_pushes (
      id uuid primary key default gen_random_uuid(),
      build_id uuid not null references builds(id) on delete cascade,
      client_id uuid references clients(id) on delete set null,
      platform text not null,
      target text not null default '',
      status text not null default 'done',
      report jsonb not null default '{}'::jsonb,
      pushed_by uuid,
      created_at timestamptz not null default now()
    );
    create index if not exists build_pushes_build_idx on build_pushes(build_id, created_at desc);
    -- The Money hub (see src/money.js): invoices Future Basics sends (and past ones, imported), and every payment received against them.
    -- Only the admins named in MONEY_ACCESS_EMAILS can read these. Bank details are never stored here: they live in the Money setting the invoice PDF prints.
    -- Site prototypes (src/proto-routes.js): a prospect's existing site is read and audited, a new high-standard site is built from it, and the result is published
    -- (served at /p/<slug>, sandboxed) and put on the Builds showcase to share. html is one self-contained page.
    create table if not exists prototypes (
      id uuid primary key default gen_random_uuid(),
      slug text unique not null,
      url text not null,
      host text not null,
      company text not null default '',
      industry text not null default '',
      industry_from text not null default '',
      city text not null default '',
      notes text not null default '',
      status text not null default 'queued' check (status in ('queued','reading','building','editing','ready','failed')),
      step text not null default '',
      steps jsonb not null default '[]'::jsonb,
      facts jsonb,
      audit jsonb,
      brief jsonb,
      qa jsonb,
      html text,
      html_prev text,
      model text not null default '',
      input_tokens integer not null default 0,
      output_tokens integer not null default 0,
      cost_cents numeric(10,2) not null default 0,
      note text not null default '',
      error text not null default '',
      build_id uuid references builds(id) on delete set null,
      contact_id uuid references sales_contacts(id) on delete set null,
      deal_id uuid references sales_deals(id) on delete set null,
      views integer not null default 0,
      last_viewed_at timestamptz,
      created_by uuid references users(id) on delete set null,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now(),
      published_at timestamptz
    );
    -- The studio: every build, change and restore is a saved version of the page. html on the row is the newest (head); live_version is the one /p/<slug> serves.
    -- a prototype made elsewhere (a Shopify dev store, a staging site): kept here with its address until it is pushed to Builds for a client
    alter table prototypes add column if not exists kind text not null default 'generated';
    alter table prototypes add column if not exists external_url text not null default '';
    alter table prototypes add column if not exists access_note text not null default '';
    alter table prototypes add column if not exists head_version integer not null default 0;
    alter table prototypes add column if not exists live_version integer;
    alter table prototypes drop constraint if exists prototypes_status_check;
    alter table prototypes add constraint prototypes_status_check check (status in ('queued','reading','building','editing','ready','failed'));
    create table if not exists prototype_versions (
      id uuid primary key default gen_random_uuid(),
      prototype_id uuid not null references prototypes(id) on delete cascade,
      n integer not null,
      source text not null check (source in ('build','rebuild','edit','restore')),
      instruction text not null default '',
      html text not null,
      qa jsonb,
      changes jsonb,
      model text not null default '',
      input_tokens integer not null default 0,
      output_tokens integer not null default 0,
      cost_cents numeric(10,2) not null default 0,
      note text not null default '',
      created_by uuid references users(id) on delete set null,
      created_at timestamptz not null default now(),
      unique (prototype_id, n)
    );
    -- pages built before the studio become version 1, live if they were published
    insert into prototype_versions(prototype_id, n, source, html, qa, model, created_by, created_at)
      select id, 1, 'build', html, qa, model, created_by, updated_at from prototypes p where html is not null and head_version=0 and not exists (select 1 from prototype_versions v where v.prototype_id=p.id);
    update prototypes set head_version=1, live_version=case when published_at is not null then 1 end where html is not null and head_version=0;
    create index if not exists prototypes_created_idx on prototypes(created_at desc);
    create index if not exists prototypes_host_idx on prototypes(host);
    -- Lead searches (src/proto-leads.js): tired websites of small trades in a town, audited and ranked, so a rep can pick who to build a prototype for.
    create table if not exists prototype_searches (
      id uuid primary key default gen_random_uuid(),
      trade text not null default '',
      place text not null default '',
      mode text not null default 'search' check (mode in ('search','list')),
      status text not null default 'running' check (status in ('running','done','failed')),
      step text not null default '',
      queries text[] not null default '{}',
      results jsonb not null default '[]'::jsonb,
      skipped jsonb not null default '{}'::jsonb,
      error text not null default '',
      created_by uuid references users(id) on delete set null,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );
    -- Saved lead searches that run on their own (weekly by default): a trade and a town, and the searches they made.
    create table if not exists prototype_search_schedules (
      id uuid primary key default gen_random_uuid(),
      trade text not null,
      place text not null,
      every_days integer not null default 7 check (every_days between 1 and 30),
      enabled boolean not null default true,
      last_run_at timestamptz,
      created_by uuid references users(id) on delete set null,
      created_at timestamptz not null default now()
    );
    alter table prototype_searches add column if not exists schedule_id uuid references prototype_search_schedules(id) on delete cascade;
    alter table prototype_searches add column if not exists seen_at timestamptz;
    create index if not exists prototype_searches_schedule_idx on prototype_searches(schedule_id, created_at desc);
    create table if not exists money_invoices (
      id uuid primary key default gen_random_uuid(),
      number text not null unique,
      company text not null,
      contact_name text not null default '',
      contact_email text not null default '',
      address text not null default '',
      issued_on date not null,
      terms text not null default 'Due on receipt',
      due_on date not null,
      lines jsonb not null default '[]'::jsonb,
      tax_rate numeric(6,3) not null default 0,
      charge_tax boolean not null default false,
      credits jsonb not null default '[]'::jsonb,
      due_now_label text not null default 'Total due',
      due_now_cents bigint,
      subtotal_cents bigint not null,
      tax_cents bigint not null default 0,
      total_cents bigint not null,
      notes text not null default '',
      currency text not null default 'USD',
      status text not null default 'draft' check (status in ('draft','sent','paid','void','unrecorded')),
      source text not null default 'app' check (source in ('app','history','quickbooks')),
      client_id uuid references clients(id) on delete set null,
      contact_id uuid references sales_contacts(id) on delete set null,
      deal_id uuid references sales_deals(id) on delete set null,
      qb_id text,
      qb_doc_number text,
      qb_sync_token text,
      qb_link text,
      qb_synced_at timestamptz,
      sent_at timestamptz,
      paid_at timestamptz,
      created_by uuid references users(id) on delete set null,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );
    -- which kind of work an invoice is for decides its payment link: product development → a Shopify checkout, software development → QuickBooks's own pay page
    alter table money_invoices add column if not exists project_id uuid references projects(id) on delete set null;
    alter table money_invoices add column if not exists work_kind text not null default '' check (work_kind in ('','product','software'));
    alter table money_invoices add column if not exists pay_url text not null default '';
    alter table money_invoices add column if not exists pay_channel text not null default '';
    alter table money_invoices add column if not exists shopify_draft_id text not null default '';
    alter table money_invoices add column if not exists deal_id uuid references sales_deals(id) on delete set null;
    -- a store order matched to the deal it paid, and so to that deal's project (src/deal-money.js): the room counts it on the project
    alter table payments add column if not exists deal_id uuid references sales_deals(id) on delete set null;
    alter table payments add column if not exists project_id uuid references projects(id) on delete set null;
    create index if not exists payments_deal_idx on payments(deal_id) where deal_id is not null;
    -- when the invoice check last read what the store order of a paid invoice collected (null: not read yet, so it is read once)
    alter table invoices add column if not exists shopify_total_checked_at timestamptz;
    -- City Circuit, the racing game on the shop (src/race.js): a player is a Shopify customer; a win is kept per city; a run is counted once;
    -- a reward is a Shopify discount code only that customer can use (one per tier: the first win, and all seven cities)
    create table if not exists race_players (
      id uuid primary key default gen_random_uuid(),
      shopify_customer_id text not null unique,
      created_at timestamptz not null default now(),
      seen_at timestamptz not null default now()
    );
    create table if not exists race_wins (
      player_id uuid not null references race_players(id) on delete cascade,
      city text not null,
      best_ms integer not null,
      position smallint not null,
      wins integer not null default 1,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now(),
      primary key (player_id, city)
    );
    create table if not exists race_runs (
      id uuid primary key,
      player_id uuid not null references race_players(id) on delete cascade,
      city text not null,
      time_ms integer not null,
      position smallint not null,
      created_at timestamptz not null default now()
    );
    -- how runs of the Arcade went on people's devices, as counts for a day: nothing about who
    create table if not exists race_health (
      day date not null default current_date,
      kind text not null,
      city text not null,
      device text not null,
      event text not null,
      n integer not null default 0,
      primary key (day, kind, city, device, event)
    );
    create table if not exists race_rewards (
      id uuid primary key default gen_random_uuid(),
      player_id uuid not null references race_players(id) on delete cascade,
      tier text not null,
      percent smallint not null,
      code text,
      discount_id text,
      expires_at timestamptz,
      sent_to text,
      sent_at timestamptz,
      created_at timestamptz not null default now(),
      unique (player_id, tier)
    );
    -- the product that is only sold in the game: each player's one checkout for it, and whether it was paid
    create table if not exists race_drop_claims (
      player_id uuid not null references race_players(id) on delete cascade,
      product_id text not null,
      variant_id text not null,
      size text,
      draft_id text,
      url text,
      bought_at timestamptz,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now(),
      primary key (player_id, product_id)
    );
    create index if not exists money_invoices_deal_idx on money_invoices (deal_id) where deal_id is not null;
    create index if not exists money_invoices_status_idx on money_invoices (status, due_on);
    create index if not exists money_invoices_company_idx on money_invoices (lower(company));
    create table if not exists money_payments (
      id uuid primary key default gen_random_uuid(),
      invoice_id uuid references money_invoices(id) on delete set null,
      source text not null default 'manual' check (source in ('manual','history','quickbooks','shopify')),
      method text not null default 'other',
      company text not null default '',
      amount_cents bigint not null check (amount_cents > 0),
      currency text not null default 'USD',
      paid_on date not null,
      reference text not null default '',
      note text not null default '',
      qb_id text,
      created_by uuid references users(id) on delete set null,
      created_at timestamptz not null default now()
    );
    create index if not exists money_payments_invoice_idx on money_payments (invoice_id);
    create index if not exists money_payments_paid_idx on money_payments (paid_on desc);
    create unique index if not exists money_payments_qb_idx on money_payments (qb_id) where qb_id is not null;
    -- What Shopify Payments paid out, and what it kept in fees (read from Shopify; never entered by hand).
    create table if not exists money_payouts (
      shopify_id text primary key,
      issued_on date not null,
      status text not null default '',
      kind text not null default '',
      currency text not null default 'USD',
      net_cents bigint not null default 0,
      gross_cents bigint not null default 0,
      charges_cents bigint not null default 0,
      refunds_cents bigint not null default 0,
      fee_cents bigint not null default 0,
      synced_at timestamptz not null default now()
    );
    create index if not exists money_payouts_issued_idx on money_payouts (issued_on desc);
    -- The one QuickBooks Online company the Money hub is connected to. Tokens are stored sealed (never plain) and never leave the server.
    create table if not exists money_connections (
      provider text primary key check (provider in ('quickbooks')),
      realm_id text not null,
      company text not null default '',
      mode text not null default 'sandbox',
      access_sealed text,
      refresh_sealed text,
      access_expires_at timestamptz,
      refresh_expires_at timestamptz,
      status text not null default 'connected' check (status in ('connected','needs-reconnect')),
      last_error text not null default '',
      last_sync_at timestamptz,
      sync_cursor timestamptz,
      connected_by uuid references users(id) on delete set null,
      connected_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );
    -- A teammate's handwritten signature in blue ink (src/signatures.js): every one they give is kept as a mark, so a document keeps the mark it
    -- was signed with; staff_signatures says which mark is theirs now
    create table if not exists signature_marks (
      id uuid primary key default gen_random_uuid(),
      user_id uuid references users(id) on delete set null,
      png bytea not null,
      width integer not null,
      height integer not null,
      created_at timestamptz not null default now()
    );
    create table if not exists staff_signatures (
      user_id uuid primary key references users(id) on delete cascade,
      mark_id uuid not null references signature_marks(id),
      updated_at timestamptz not null default now()
    );
    -- Contracts for digital work: a fixed-fee agreement built from a deal and its project, signed from a private link (see contracts.js). The signing link is
    -- never stored (it is made from the contract's id, a version and the server's secret); what was signed is the content as it stood when it was sent, and doc_hash proves it has not changed since.
    create table if not exists contracts (
      id uuid primary key default gen_random_uuid(),
      number text not null unique,
      version integer not null default 1,
      supersedes_id uuid references contracts(id) on delete set null,
      kind text not null default 'other' check (kind in ('website','app','other')),
      title text not null,
      status text not null default 'draft' check (status in ('draft','sent','signed_by_client','executed','declined','void','expired')),
      deal_id uuid references sales_deals(id) on delete set null,
      project_id uuid references projects(id) on delete set null,
      client_id uuid references clients(id) on delete set null,
      contact_id uuid references sales_contacts(id) on delete set null,
      content jsonb not null,
      total_cents bigint not null,
      currency text not null default 'USD',
      token_version integer not null default 1,
      doc_hash text,
      sent_at timestamptz,
      sent_to text,
      expires_at timestamptz,
      last_reminder_at timestamptz,
      first_viewed_at timestamptz,
      last_viewed_at timestamptz,
      view_count integer not null default 0,
      client_signature jsonb,
      provider_signature jsonb,
      declined jsonb,
      void_reason text not null default '',
      executed_at timestamptz,
      invoices_at timestamptz,
      created_by uuid references users(id) on delete set null,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );
    create index if not exists contracts_deal_idx on contracts (deal_id) where deal_id is not null;
    create index if not exists contracts_status_idx on contracts (status, updated_at desc);
    create table if not exists contract_events (
      id bigserial primary key,
      contract_id uuid not null references contracts(id) on delete cascade,
      kind text not null,
      actor text not null default '',
      detail text not null default '',
      meta jsonb not null default '{}'::jsonb,
      ip text not null default '',
      at timestamptz not null default now()
    );
    create index if not exists contract_events_idx on contract_events (contract_id, at);
    alter table money_invoices add column if not exists contract_id uuid references contracts(id) on delete set null;
    alter table money_invoices add column if not exists contract_seq integer;
    -- the note on an automatic payment's invoice said "Paid by card on file" before anything was paid; it says what will happen instead
    update money_invoices set notes = regexp_replace(notes, 'Paid by (card|ACH bank debit) on file \\(automatic payments authorized\\)\\.', 'Taken automatically from the ' || case when notes like 'Paid by card%' then 'card' else 'bank account' end || ' on file when it falls due. Nothing to do.') where notes like 'Paid by %on file (automatic payments authorized).%';
    -- the receipt sent once it was paid (src/receipt-pdf.js)
    alter table money_invoices add column if not exists receipt_sent_at timestamptz;
    alter table money_invoices add column if not exists receipt_sent_to text;
    -- how the client pays an invoice, chosen when it is made: '' (by the kind of work: QuickBooks for software, Shopify for products), stripe (our pay page), quickbooks, shopify
    alter table money_invoices add column if not exists pay_with text not null default '';
    alter table money_invoices add column if not exists stripe_customer_id text not null default '';
    alter table money_invoices add column if not exists stripe_pi text not null default '';
    alter table money_payments drop constraint if exists money_payments_source_check;
    alter table money_payments add constraint money_payments_source_check check (source in ('manual','history','quickbooks','shopify','stripe'));
    -- Automatic payments on a signed contract (autopay.js). The card or bank account is kept at the processor (QuickBooks Payments): we hold only its id and the last four digits.
    alter table contracts add column if not exists delivered_on date;
    -- physical product development agreements: the kind column's check also allows 'product'
    alter table contracts drop constraint if exists contracts_kind_check;
    alter table contracts add constraint contracts_kind_check check (kind in ('website','app','other','product'));
    alter table contracts add column if not exists autopay_paused_at timestamptz;
    alter table contracts add column if not exists autopay_paused_by text;
    -- closed out: settled outside the signing flow (paid on its invoice without being signed), or the work done and paid; the status it was closed from comes back on reopening
    alter table contracts drop constraint if exists contracts_status_check;
    alter table contracts add constraint contracts_status_check check (status in ('draft','sent','signed_by_client','executed','declined','void','expired','closed'));
    alter table contracts add column if not exists closed_at timestamptz;
    alter table contracts add column if not exists closed_by text;
    alter table contracts add column if not exists close_note text not null default '';
    alter table contracts add column if not exists closed_from text;
    -- the order quote a contract was drawn up from, so the quote (in the room and in Sales) opens its contract instead of offering another
    alter table contracts add column if not exists quote_id uuid references order_quotes(id) on delete set null;
    create table if not exists contract_payment_methods (
      id uuid primary key default gen_random_uuid(),
      contract_id uuid not null references contracts(id) on delete cascade,
      processor text not null default 'quickbooks',
      kind text not null check (kind in ('card','bank')),
      customer_id text not null,
      instrument_id text not null,
      label text not null default '',
      last4 text not null default '',
      exp text not null default '',
      consent jsonb not null default '{}'::jsonb,
      status text not null default 'active' check (status in ('active','removed')),
      created_at timestamptz not null default now(),
      removed_at timestamptz
    );
    create unique index if not exists contract_payment_methods_active_idx on contract_payment_methods (contract_id) where status = 'active';
    create table if not exists contract_charges (
      id uuid primary key default gen_random_uuid(),
      contract_id uuid not null references contracts(id) on delete cascade,
      seq integer not null,
      attempt integer not null default 1,
      invoice_id uuid references money_invoices(id) on delete set null,
      method_id uuid references contract_payment_methods(id) on delete set null,
      kind text not null check (kind in ('card','bank')),
      amount_cents bigint not null check (amount_cents > 0),
      currency text not null default 'USD',
      status text not null default 'pending' check (status in ('pending','succeeded','failed')),
      request_id text not null unique,
      charge_id text,
      error text not null default '',
      due_on text,
      next_retry_on text,
      triggered_by text not null default 'job',
      booked_at timestamptz,
      book_error text not null default '',
      qb_payment_id text,
      receipt_sent_at timestamptz,
      created_at timestamptz not null default now(),
      settled_at timestamptz,
      unique (contract_id, seq, attempt)
    );
    alter table contract_charges add column if not exists fee_cents bigint;
    alter table contract_charges add column if not exists net_cents bigint;
    alter table money_connections add column if not exists scope text not null default 'com.intuit.quickbooks.accounting';
    -- a contract made before it was tied to a client room (a blank one, or one whose signer sits in a room): tie it by the signer's own sign-in so it shows in their hub
    update contracts c set client_id = u.client_id from users u join clients cl on cl.id = u.client_id
      where c.client_id is null and cl.slug <> 'future-basics' and cl.archived_at is null and lower(u.email) = lower(c.content->'client'->>'signerEmail');
    create index if not exists shopify_exports_store_idx on shopify_exports(store_id, product_id, created_at desc);
    create table if not exists tech_pack_versions (
      id uuid primary key default gen_random_uuid(),
      tech_pack_id uuid not null references tech_packs(id) on delete cascade,
      version integer not null,
      data jsonb not null,
      verification jsonb not null default '{}',
      note text,
      published_at timestamptz not null default now(),
      published_by uuid references users(id),
      locked_at timestamptz,
      unique(tech_pack_id, version)
    );
    insert into tech_pack_versions(tech_pack_id,version,data,verification,published_at,published_by,locked_at)
      select id,version,published_data,verification,published_at,published_by,locked_at from tech_packs where published_at is not null and published_data is not null
      on conflict(tech_pack_id,version) do nothing;
    alter table quotes add column if not exists tech_pack_version integer;
    -- the deal in Sales a product's quotes are (every version of a product's quote is the same deal)
    alter table quotes add column if not exists deal_id uuid references sales_deals(id) on delete set null;
    alter table production_runs add column if not exists tech_pack_version integer;
    -- The sites we build, watched: one row of current state per build with a live address, and a short history for uptime.
    create table if not exists site_monitors (
      build_id uuid primary key references builds(id) on delete cascade,
      url text not null,
      state text not null default 'unknown' check (state in ('unknown','up','slow','down')),
      http_status int, response_ms int,
      last_error text not null default '',
      checked_at timestamptz, last_up_at timestamptz, down_since timestamptz,
      fails int not null default 0, slows int not null default 0,
      cert_expires_at timestamptz, domain_expires_at timestamptz, domain_checked_at timestamptz,
      alerts jsonb not null default '{}'::jsonb
    );
    create table if not exists site_checks (
      id bigserial primary key,
      build_id uuid not null references builds(id) on delete cascade,
      at timestamptz not null default now(),
      ok boolean not null, ms int, status int
    );
    create index if not exists site_checks_build_idx on site_checks (build_id, at desc);
    create table if not exists notifications (
      id bigserial primary key,
      client_id uuid not null references clients(id) on delete cascade,
      user_id uuid references users(id) on delete cascade,
      type text not null,
      title text not null,
      entity_type text,
      entity_id text,
      read_at timestamptz,
      created_at timestamptz not null default now()
    );
    create table if not exists consignments (
      id uuid primary key default gen_random_uuid(),
      token text unique not null,
      seller_name text not null,
      seller_email text not null,
      seller_phone text,
      item_title text not null,
      brand text,
      size text,
      condition text not null,
      deal_type text not null default 'either',
      asking_cents integer,
      details text,
      status text not null default 'submitted',
      agreed_cents integer,
      staff_notes text,
      source text not null default 'storefront',
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );
    create index if not exists consignments_status_idx on consignments(status,created_at desc);
    create index if not exists consignments_email_idx on consignments(seller_email);
    create table if not exists consignment_images (
      id uuid primary key default gen_random_uuid(),
      consignment_id uuid not null references consignments(id) on delete cascade,
      original_name text not null,
      storage_name text unique not null,
      mime_type text,
      size_bytes bigint not null,
      created_at timestamptz not null default now()
    );
    create table if not exists consignment_offers (
      id uuid primary key default gen_random_uuid(),
      consignment_id uuid not null references consignments(id) on delete cascade,
      by text not null check (by in ('store','seller')),
      kind text not null check (kind in ('offer','counter','accept','decline')),
      amount_cents integer,
      note text,
      status text not null default 'open' check (status in ('open','superseded','accepted','declined')),
      created_at timestamptz not null default now()
    );
    create index if not exists consignment_offers_idx on consignment_offers(consignment_id,created_at);
    create table if not exists product_offers (
      id uuid primary key default gen_random_uuid(),
      token text unique not null,
      shopify_product_id text not null,
      shopify_variant_id text not null,
      product_title text not null,
      variant_title text,
      image_url text,
      buyer_name text not null,
      buyer_email text not null,
      buyer_phone text,
      quantity integer not null default 1,
      list_price_cents integer not null,
      current_amount_cents integer not null,
      agreed_cents integer,
      status text not null default 'awaiting_payment' check (status in ('awaiting_payment','pending_review','countered','accepted','declined','expired','cancelled')),
      awaiting_counter_payment boolean not null default false,
      respond_by timestamptz,
      payment_due_by timestamptz,
      shopify_draft_order_id text,
      shopify_draft_order_invoice_url text,
      shopify_order_id text,
      shopify_order_name text,
      staff_notes text,
      source text not null default 'storefront',
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );
    create index if not exists product_offers_status_idx on product_offers(status,created_at desc);
    create index if not exists product_offers_email_idx on product_offers(buyer_email);
    create table if not exists product_offer_moves (
      id uuid primary key default gen_random_uuid(),
      offer_id uuid not null references product_offers(id) on delete cascade,
      by text not null check (by in ('buyer','store','system')),
      kind text not null check (kind in ('offer','paid','counter','accept','decline','expire','cancel')),
      amount_cents integer,
      note text,
      created_at timestamptz not null default now()
    );
    create index if not exists product_offer_moves_idx on product_offer_moves(offer_id,created_at);
    -- A sample review filled in by the room's team (or staff) around the table (src/sample-form.js): made from the tech pack version the sample
    -- was made to, saved as people type (rev counts saves, so two people on one review merge instead of overwriting), handed over into the pack's
    -- draft, then applied as the next version.
    create table if not exists sample_reviews (
      id uuid primary key default gen_random_uuid(),
      client_id uuid not null references clients(id) on delete cascade,
      product_id uuid not null references products(id) on delete cascade,
      tech_pack_id uuid not null references tech_packs(id) on delete cascade,
      stage text not null,
      pack_version integer not null default 0,
      form jsonb not null default '{}'::jsonb,
      status text not null default 'open' check (status in ('open','handed-over','applied')),
      rev integer not null default 1,
      created_by uuid references users(id) on delete set null,
      updated_by uuid references users(id) on delete set null,
      updated_by_name text not null default '',
      handed_over_at timestamptz, handed_over_by uuid references users(id) on delete set null,
      applied_at timestamptz, applied_by uuid references users(id) on delete set null, applied_version integer,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );
    -- who last saved the pack by hand (staff, the client's team, a sample review handed over): a save from an older copy is refused only when it was someone else
    alter table tech_packs add column if not exists updated_by uuid references users(id) on delete set null;
    create unique index if not exists sample_reviews_live_idx on sample_reviews(tech_pack_id,stage) where status<>'applied';
    create index if not exists sample_reviews_product_idx on sample_reviews(product_id,updated_at desc);
    -- AI access keys (src/mcp-routes.js): a room's key for its own AI tool (Claude Code, Claude Desktop, Cursor…) to use the Design Lab through the
    -- connector at /mcp. Only a hash is kept (the key is shown once); every call runs as the person who made it, inside their room, through
    -- the same routes and the same Lab gate as the pages.
    create table if not exists ai_keys (
      id uuid primary key default gen_random_uuid(),
      client_id uuid not null references clients(id) on delete cascade,
      user_id uuid not null references users(id) on delete cascade,
      name text not null default '',
      prefix text not null,
      hash text not null unique,
      calls integer not null default 0,
      created_at timestamptz not null default now(),
      last_used_at timestamptz,
      revoked_at timestamptz
    );
    create index if not exists ai_keys_client_idx on ai_keys(client_id,created_at desc);
    -- Team chat inside a room (src/team-chat-routes.js): channels for the room's team; Future Basics reads and writes only in channels the team
    -- brought it into (staff_in), by adding it or by mentioning @futurebasics.
    create table if not exists team_channels (
      id uuid primary key default gen_random_uuid(),
      client_id uuid not null references clients(id) on delete cascade,
      name text not null,
      product_id uuid references products(id) on delete set null,
      staff_in boolean not null default false,
      created_by uuid references users(id) on delete set null,
      created_at timestamptz not null default now(),
      archived_at timestamptz
    );
    create unique index if not exists team_channels_name_idx on team_channels(client_id,lower(name)) where archived_at is null;
    create unique index if not exists team_channels_product_idx on team_channels(client_id,product_id) where product_id is not null and archived_at is null;
    create table if not exists team_messages (
      id uuid primary key default gen_random_uuid(),
      channel_id uuid not null references team_channels(id) on delete cascade,
      client_id uuid not null references clients(id) on delete cascade,
      author_id uuid references users(id) on delete set null,
      author_role text not null check (author_role in ('admin','client','system')),
      author_name text not null default '',
      body text not null,
      reply_to_id uuid references team_messages(id) on delete set null,
      mentions uuid[] not null default '{}',
      created_at timestamptz not null default now(),
      edited_at timestamptz,
      deleted_at timestamptz
    );
    create index if not exists team_messages_thread_idx on team_messages(channel_id,created_at);
    create table if not exists team_channel_reads (
      channel_id uuid not null references team_channels(id) on delete cascade,
      user_id uuid not null references users(id) on delete cascade,
      last_read_at timestamptz not null default now(),
      primary key (channel_id,user_id)
    );
    -- Who is on what right now (src/workspace-routes.js): a heartbeat every few seconds from a page that has a pack, a piece or a review open
    create table if not exists workspace_presence (
      user_id uuid not null references users(id) on delete cascade,
      client_id uuid not null references clients(id) on delete cascade,
      entity_type text not null,
      entity_id text not null,
      name text not null default '',
      role text not null default 'client',
      mode text not null default 'viewing' check (mode in ('viewing','editing')),
      seen_at timestamptz not null default now(),
      primary key (user_id,entity_type,entity_id)
    );
    create index if not exists workspace_presence_entity_idx on workspace_presence(entity_type,entity_id,seen_at desc);
    alter table workspace_presence alter column client_id drop not null; -- null: a Studio concept staff draw for no room yet (only staff see it)
    -- Assign and track: a piece of work given to someone on the room's team (or Future Basics), with where it stands and when it is due
    create table if not exists work_assignments (
      id uuid primary key default gen_random_uuid(),
      client_id uuid not null references clients(id) on delete cascade,
      product_id uuid references products(id) on delete cascade,
      title text not null,
      notes text not null default '',
      assignee_id uuid references users(id) on delete set null,
      assignee_fb boolean not null default false,
      status text not null default 'todo' check (status in ('todo','doing','review','done')),
      due date,
      created_by uuid references users(id) on delete set null,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now(),
      done_at timestamptz
    );
    alter table work_assignments add column if not exists assignee_fb boolean not null default false;
    create index if not exists work_assignments_room_idx on work_assignments(client_id,status,due);
    -- a task can belong to a project (a go-live checklist is pushed onto one); source says where it came from ('go-live', or '' for one made by hand)
    alter table work_assignments add column if not exists project_id uuid references projects(id) on delete set null;
    alter table work_assignments add column if not exists source text not null default '';
    create index if not exists work_assignments_fb_idx on work_assignments(status) where assignee_fb;
    insert into clients(slug,name,email_domains)
      values ('ouster','Ouster',array['ouster.io','ouster.com'])
      on conflict (slug) do nothing;
    insert into clients(slug,name,email_domains,shopify_customer_id,total_spent_cents) values
      ('future-basics','Future Basics',array['thefuturebasics.com'],null,0),
      ('tools-for-humanity','Tools for Humanity',array['toolsforhumanity.com'],'gid://shopify/Customer/9213023420613',3587500),
      ('britax','Britax Child Safety',array['britax.com'],'gid://shopify/Customer/9131845976261',100),
      ('famehouse-umg','Famehouse / UMG',array['umusic.com'],'gid://shopify/Customer/8841857761477',100)
      on conflict(slug) do update set name=excluded.name,
        shopify_customer_id=excluded.shopify_customer_id,total_spent_cents=excluded.total_spent_cents;
    insert into products(client_id,shopify_handle,title,status,current_stage,owner,risk_level)
      select c.id, v.handle, v.title, 'in-development', v.stage, 'Future Basics', v.risk
      from clients c cross join (values
        ('ouster-wide-mouth-bottle','Ouster Wide-Mouth Bottle','development','on-track'),
        ('omt-01-work-jacket','OMT-01 Work Jacket','sampling','attention'),
        ('sensor-lineup-tee-black','Sensor Lineup Tee - Black','approval','on-track'),
        ('sensor-lineup-tee-natural','Sensor Lineup Tee - Natural','development','on-track'),
        ('ouster-desk-mat','Ouster Desk Mat','quoting','on-track'),
        ('point-cloud-print-framed','Point Cloud Print - Framed','brief','on-track'),
        ('ouster-cap-natural','Ouster Cap - Natural','sampling','on-track'),
        ('ouster-cap-olive','Ouster Cap - Olive','sampling','on-track'),
        ('ouster-cap-black','Ouster Cap - Black','approval','attention')
      ) as v(handle,title,stage,risk)
      where c.slug='ouster' on conflict(client_id,shopify_handle) do nothing;
    update products p set shopify_product_id=v.shopify_id
      from (values
        ('ouster-wide-mouth-bottle','gid://shopify/Product/8982881468613'),
        ('omt-01-work-jacket','gid://shopify/Product/8982881501381'),
        ('sensor-lineup-tee-black','gid://shopify/Product/8982881534149'),
        ('sensor-lineup-tee-natural','gid://shopify/Product/8982881599685'),
        ('ouster-desk-mat','gid://shopify/Product/8982881632453'),
        ('point-cloud-print-framed','gid://shopify/Product/8982881665221'),
        ('ouster-cap-natural','gid://shopify/Product/8982881697989'),
        ('ouster-cap-olive','gid://shopify/Product/8982881730757'),
        ('ouster-cap-black','gid://shopify/Product/8982881763525')
      ) v(handle,shopify_id) where p.shopify_handle=v.handle;
    insert into projects(client_id,name,status,milestone)
      select c.id,'General development','active','In progress' from clients c
      where c.slug<>'future-basics' on conflict(client_id,name) do nothing;
    update products p set project_id=pr.id from projects pr
      where p.project_id is null and pr.client_id=p.client_id and pr.name='General development';
    insert into milestones(product_id,name,status,sort_order)
      select p.id, m.name, case when m.n < 3 then 'complete' when m.n = 3 then 'current' else 'upcoming' end, m.n
      from products p cross join (values (1,'Brief'),(2,'Concept'),(3,'Development'),(4,'Sample'),(5,'Approval'),(6,'Production'),(7,'Quality'),(8,'Delivery')) m(n,name)
      where not exists(select 1 from milestones x where x.product_id=p.id);
  `);
  await createLabPlansTables(pool); // the Design Lab's plans, credits bought and Stripe checkouts (src/lab-plans.js)
}
