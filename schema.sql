-- Request Desk schema. Safe to run more than once.

create table if not exists users (
  id          serial primary key,
  email       text not null unique,
  name        text,
  image       text,
  created_at  timestamptz not null default now()
);

create table if not exists clients (
  id            serial primary key,
  name          text not null unique,
  aliases       text[] not null default '{}',
  site_url      text,
  platform      text,
  hosting       text,
  account_lead  text,
  site_status   text not null default 'Live (maintenance)'
                check (site_status in ('Live (maintenance)', 'In build', 'Redesign', 'Migration', 'Paused')),
  last_contact  date,
  notes         text,
  created_at    timestamptz not null default now()
);

-- Every message that reaches the tool is stored here first, so nothing is lost
-- even if the AI step fails. (source, source_ref) stops the same message being
-- logged twice.
create table if not exists intake_messages (
  id            serial primary key,
  source        text not null,
  source_ref    text,
  source_link   text,
  sender        text,
  raw_text      text,
  received_at   timestamptz not null default now(),
  outcome       text not null default 'pending'
                check (outcome in ('pending', 'logged', 'no_request', 'failed')),
  error         text
);
create unique index if not exists intake_messages_source_ref
  on intake_messages (source, source_ref) where source_ref is not null;

create table if not exists requests (
  id                serial primary key,
  title             text not null,
  details           text,
  client_id         integer references clients(id) on delete set null,
  priority          text not null default 'Normal'
                    check (priority in ('Urgent', 'High', 'Normal', 'Low')),
  status            text not null default 'New'
                    check (status in ('New', 'In progress', 'Waiting on client', 'Ready for review', 'On hold', 'Done')),
  assignee_id       integer references users(id) on delete set null,
  due_date          date,
  requested_by      text,
  page_url          text,
  source            text not null default 'manual'
                    check (source in ('manual', 'paste', 'screenshot', 'slack', 'gmail', 'gchat', 'whatsapp')),
  source_link       text,
  message_id        integer references intake_messages(id) on delete set null,
  ai_confidence     real,
  needs_review      boolean not null default false,
  created_by        text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  completed_at      timestamptz
);
create index if not exists requests_open on requests (status) where status <> 'Done';
create index if not exists requests_client on requests (client_id);

create table if not exists request_events (
  id          serial primary key,
  request_id  integer not null references requests(id) on delete cascade,
  actor       text,
  action      text not null,
  created_at  timestamptz not null default now()
);
create index if not exists request_events_request on request_events (request_id);

-- Starting client list. Edit names, platforms and hosting later on the Clients page.
insert into clients (name, aliases, platform, hosting, site_status) values
  ('8THWNDR', '{"8thwndr.com","8th Wonder"}', 'Shopify', null, 'Live (maintenance)'),
  ('Agape Treatment Center', '{"Agape","agapetc.com"}', 'WordPress + Salient', 'WP Engine', 'Live (maintenance)'),
  ('Avisa Recovery', '{"Avisa","avisarecovery.com"}', null, null, 'Live (maintenance)'),
  ('Calusa Recovery', '{"Calusa","calusarecovery.com"}', 'WordPress + Elementor', null, 'Live (maintenance)'),
  ('Future Feeding (Little Spoon)', '{"Future Feeding","futurefeeding.com","Feeding Experts 101","FE101"}', null, null, 'In build'),
  ('Glendale Parade Store', '{"Glendale","glendale.com"}', 'BigCommerce + CodeIgniter admin', null, 'Live (maintenance)'),
  ('Halo Luxe', '{"haloluxe.com"}', 'Shopify', null, 'Live (maintenance)'),
  ('Highline Cabinetry', '{"Highline","highlinecabinetry.com"}', 'WordPress + Divi', null, 'Live (maintenance)'),
  ('Little Spoon', '{"littlespoon.com"}', 'Moving to Shopify', null, 'Migration'),
  ('Project Pulse (internal)', '{"Project Pulse","projectpulse"}', null, null, 'Live (maintenance)'),
  ('Relevance Recovery', '{"Relevance","relevancerecovery.com"}', 'WordPress', 'WP Engine', 'Live (maintenance)'),
  ('Reprieve Treatment NJ', '{"Reprieve","reprievetreatmentnj.com"}', 'WordPress + Bricks', null, 'Live (maintenance)'),
  ('Resilience Recovery Resources', '{"Resilience","RRR","resiliencerecoveryresources.com"}', null, null, 'Redesign'),
  ('Ridgway Industries', '{"Ridgway","ridgwayindustries.com"}', 'WordPress', null, 'Live (maintenance)'),
  ('Roxanne Rizzo', '{"Roxanne Rizzo New York","Bronze Glow"}', 'Shopify', null, 'Live (maintenance)'),
  ('The Row Savannah', '{"The Row","The Row on Gordon","therowsavannah.com"}', 'WordPress + Elementor', null, 'Live (maintenance)')
on conflict (name) do nothing;
