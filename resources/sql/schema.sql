--
-- PostgreSQL database dump
--

\restrict linq

-- Dumped from database version 17.12 (Debian 17.12-1.pgdg13+1)
-- Dumped by pg_dump version 17.12 (Debian 17.12-1.pgdg13+1)

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: bot_classification_reason; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.bot_classification_reason AS ENUM (
    'missing_user_agent',
    'isbot_match',
    'pattern_match',
    'unknown'
);


--
-- Name: link_type; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.link_type AS ENUM (
    'redirect',
    'tree',
    'pixel'
);


--
-- Name: platform; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.platform AS ENUM (
    'android',
    'ios',
    'desktop'
);


--
-- Name: qr_pattern; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.qr_pattern AS ENUM (
    'squares',
    'rounded',
    'dots'
);


--
-- Name: resource_status; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.resource_status AS ENUM (
    'active',
    'archived'
);


--
-- Name: visit_dimension; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.visit_dimension AS ENUM (
    'total',
    'platform',
    'os',
    'browser',
    'referer',
    'destination',
    'slug',
    'utm_source',
    'utm_medium',
    'utm_campaign',
    'utm_content',
    'utm_term',
    'device_type'
);


--
-- Name: orphan_visit_rollups(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.orphan_visit_rollups() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  DELETE FROM "visit_days" WHERE "link_id" = old.id;
  DELETE FROM "visit_counts" WHERE "link_id" = old.id;
  RETURN NULL;
END $$;


--
-- Name: record_visit_rollup(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.record_visit_rollup() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
  d date := (new.visited_at AT TIME ZONE 'UTC')::date;
BEGIN
  INSERT INTO "visit_days" ("day", "domain_id", "link_id", "dimension", "value", "is_bot", "count")
  SELECT d, new.domain_id, new.link_id, dims.dim, dims.val, new.is_bot, 1
  FROM (VALUES
    ('total'::visit_dimension,        ''::text),
    ('platform'::visit_dimension,     new.platform::text),
    ('os'::visit_dimension,           coalesce(new.os, '')::text),
    ('browser'::visit_dimension,      coalesce(new.browser, '')::text),
    ('referer'::visit_dimension,      coalesce(new.referer_host, '')::text),
    ('destination'::visit_dimension,  coalesce(new.destination, '')::text),
    ('slug'::visit_dimension,         new.slug_requested::text),
    ('utm_source'::visit_dimension,   coalesce(new.utm_source, '')::text),
    ('utm_medium'::visit_dimension,   coalesce(new.utm_medium, '')::text),
    ('utm_campaign'::visit_dimension, coalesce(new.utm_campaign, '')::text),
    ('utm_content'::visit_dimension,  coalesce(new.utm_content, '')::text),
    ('utm_term'::visit_dimension,     coalesce(new.utm_term, '')::text),
    ('device_type'::visit_dimension,  coalesce(new.device_type, '')::text)
  ) AS dims(dim, val)
  ON CONFLICT ("day", "domain_id", "link_id", "dimension", "value", "is_bot")
    DO UPDATE SET "count" = "visit_days"."count" + 1;
  INSERT INTO "visit_counts" ("domain_id", "link_id", "human", "bot", "last_visit_at")
  VALUES (
    new.domain_id,
    new.link_id,
    CASE WHEN new.is_bot THEN 0 ELSE 1 END,
    CASE WHEN new.is_bot THEN 1 ELSE 0 END,
    new.visited_at
  )
  ON CONFLICT ("domain_id", "link_id") DO UPDATE SET
    "human" = "visit_counts"."human" + excluded."human",
    "bot" = "visit_counts"."bot" + excluded."bot",
    "last_visit_at" = greatest("visit_counts"."last_visit_at", excluded."last_visit_at");
  RETURN NULL;
END $$;


--
-- Name: referer_host(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.referer_host(u text) RETURNS text
    LANGUAGE sql IMMUTABLE PARALLEL SAFE
    AS $_$
  SELECT lower(regexp_replace(regexp_replace(coalesce(u, ''),
    '^[a-zA-Z][a-zA-Z0-9+.-]*://(?:[^@/]*@)?', ''), '[/?#:].*$', ''))
$_$;


SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: api_keys; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.api_keys (
    id uuid NOT NULL,
    name text NOT NULL,
    claims jsonb NOT NULL,
    key_hash text NOT NULL,
    prefix text NOT NULL,
    expires_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: domains; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.domains (
    id uuid NOT NULL,
    host text NOT NULL,
    fallback_url text,
    base_path_redirect text,
    invalid_short_url_redirect text,
    status public.resource_status DEFAULT 'active'::public.resource_status NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: link_tags; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.link_tags (
    link_id uuid NOT NULL,
    tag_id uuid NOT NULL
);


--
-- Name: link_tree_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.link_tree_items (
    id uuid NOT NULL,
    tree_id uuid NOT NULL,
    "position" integer NOT NULL,
    label text NOT NULL,
    link_id uuid,
    collapsible boolean DEFAULT false NOT NULL,
    layout text DEFAULT 'list'::text NOT NULL,
    depth smallint DEFAULT 0 NOT NULL,
    CONSTRAINT link_tree_items_collapsible_heading_check CHECK (((link_id IS NULL) OR (NOT collapsible))),
    CONSTRAINT link_tree_items_depth_check CHECK ((depth >= 0)),
    CONSTRAINT link_tree_items_depth_level_check CHECK (((depth <= 1) AND ((link_id IS NOT NULL) OR (depth = 0)))),
    CONSTRAINT link_tree_items_layout_check CHECK ((layout = ANY (ARRAY['list'::text, 'grid'::text, 'carousel'::text]))),
    CONSTRAINT link_tree_items_layout_heading_check CHECK (((link_id IS NULL) OR (layout = 'list'::text)))
);


--
-- Name: link_trees; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.link_trees (
    link_id uuid NOT NULL,
    image_url text,
    appearance text DEFAULT 'auto'::text NOT NULL,
    accent text DEFAULT '#171717'::text NOT NULL,
    button_style text DEFAULT 'filled'::text NOT NULL,
    CONSTRAINT link_trees_accent_check CHECK ((accent ~ '^#[0-9a-f]{6}$'::text)),
    CONSTRAINT link_trees_appearance_check CHECK ((appearance = ANY (ARRAY['auto'::text, 'light'::text, 'dark'::text]))),
    CONSTRAINT link_trees_button_style_check CHECK ((button_style = ANY (ARRAY['filled'::text, 'outline'::text, 'soft'::text])))
);


--
-- Name: links; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.links (
    id uuid NOT NULL,
    domain_id uuid NOT NULL,
    slug text NOT NULL,
    destination text,
    name text,
    description text,
    icon_url text,
    forward_query_params boolean DEFAULT true NOT NULL,
    preset_params jsonb DEFAULT '{}'::jsonb NOT NULL,
    status public.resource_status DEFAULT 'active'::public.resource_status NOT NULL,
    expires_at timestamp with time zone,
    listed boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    type public.link_type DEFAULT 'redirect'::public.link_type NOT NULL,
    thumbnail_url text,
    CONSTRAINT links_destination_by_type CHECK (((type = 'redirect'::public.link_type) = (destination IS NOT NULL)))
);


--
-- Name: qr_codes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.qr_codes (
    id uuid NOT NULL,
    link_id uuid NOT NULL,
    name text,
    dot_color text DEFAULT '#000000'::text NOT NULL,
    bg_color text DEFAULT '#ffffff'::text NOT NULL,
    pattern public.qr_pattern DEFAULT 'squares'::public.qr_pattern NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: rules; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.rules (
    id uuid NOT NULL,
    link_id uuid NOT NULL,
    "position" integer NOT NULL,
    destination text NOT NULL,
    conditions jsonb NOT NULL
);


--
-- Name: tags; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tags (
    id uuid NOT NULL,
    name text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: visit_counts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.visit_counts (
    domain_id uuid NOT NULL,
    link_id uuid,
    human bigint DEFAULT 0 NOT NULL,
    bot bigint DEFAULT 0 NOT NULL,
    last_visit_at timestamp with time zone
);


--
-- Name: visit_days; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.visit_days (
    day date NOT NULL,
    domain_id uuid NOT NULL,
    link_id uuid,
    dimension public.visit_dimension NOT NULL,
    value text NOT NULL,
    is_bot boolean NOT NULL,
    count bigint DEFAULT 0 NOT NULL
);


--
-- Name: visits; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.visits (
    id uuid NOT NULL,
    link_id uuid,
    domain_id uuid NOT NULL,
    slug_requested text NOT NULL,
    visited_at timestamp with time zone DEFAULT now() NOT NULL,
    is_bot boolean NOT NULL,
    platform public.platform NOT NULL,
    os text,
    browser text,
    user_agent text,
    referer text,
    referer_host text GENERATED ALWAYS AS (public.referer_host(referer)) STORED,
    destination text,
    query_params jsonb,
    bot_classification_reason public.bot_classification_reason,
    utm_source text GENERATED ALWAYS AS (NULLIF("left"(lower(btrim(((query_params -> 'utm_source'::text) ->> 0))), 200), ''::text)) STORED,
    utm_medium text GENERATED ALWAYS AS (NULLIF("left"(lower(btrim(((query_params -> 'utm_medium'::text) ->> 0))), 200), ''::text)) STORED,
    utm_campaign text GENERATED ALWAYS AS (NULLIF("left"(lower(btrim(((query_params -> 'utm_campaign'::text) ->> 0))), 200), ''::text)) STORED,
    utm_content text GENERATED ALWAYS AS (NULLIF("left"(lower(btrim(((query_params -> 'utm_content'::text) ->> 0))), 200), ''::text)) STORED,
    utm_term text GENERATED ALWAYS AS (NULLIF("left"(lower(btrim(((query_params -> 'utm_term'::text) ->> 0))), 200), ''::text)) STORED,
    device_type text GENERATED ALWAYS AS (
CASE
    WHEN (NULLIF(btrim(user_agent), ''::text) IS NULL) THEN NULL::text
    WHEN ((user_agent ~* 'ipad|tablet|kindle|silk/|playbook'::text) OR ((user_agent ~* 'android'::text) AND (user_agent !~* 'mobi'::text))) THEN 'tablet'::text
    WHEN (user_agent ~* 'mobi|iphone|ipod|android|blackberry|opera mini|windows phone'::text) THEN 'mobile'::text
    ELSE 'desktop'::text
END) STORED,
    country text,
    region text
)
WITH (autovacuum_vacuum_insert_scale_factor='0.02');


--
-- Name: api_keys api_keys_key_hash_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.api_keys
    ADD CONSTRAINT api_keys_key_hash_unique UNIQUE (key_hash);


--
-- Name: api_keys api_keys_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.api_keys
    ADD CONSTRAINT api_keys_pkey PRIMARY KEY (id);


--
-- Name: domains domains_host_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.domains
    ADD CONSTRAINT domains_host_unique UNIQUE (host);


--
-- Name: domains domains_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.domains
    ADD CONSTRAINT domains_pkey PRIMARY KEY (id);


--
-- Name: link_tags link_tags_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.link_tags
    ADD CONSTRAINT link_tags_pkey PRIMARY KEY (link_id, tag_id);


--
-- Name: link_tree_items link_tree_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.link_tree_items
    ADD CONSTRAINT link_tree_items_pkey PRIMARY KEY (id);


--
-- Name: link_trees link_trees_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.link_trees
    ADD CONSTRAINT link_trees_pkey PRIMARY KEY (link_id);


--
-- Name: links links_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.links
    ADD CONSTRAINT links_pkey PRIMARY KEY (id);


--
-- Name: qr_codes qr_codes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.qr_codes
    ADD CONSTRAINT qr_codes_pkey PRIMARY KEY (id);


--
-- Name: rules rules_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.rules
    ADD CONSTRAINT rules_pkey PRIMARY KEY (id);


--
-- Name: tags tags_name_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tags
    ADD CONSTRAINT tags_name_unique UNIQUE (name);


--
-- Name: tags tags_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tags
    ADD CONSTRAINT tags_pkey PRIMARY KEY (id);


--
-- Name: visit_counts visit_counts_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.visit_counts
    ADD CONSTRAINT visit_counts_key UNIQUE NULLS NOT DISTINCT (domain_id, link_id);


--
-- Name: visit_days visit_days_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.visit_days
    ADD CONSTRAINT visit_days_key UNIQUE NULLS NOT DISTINCT (day, domain_id, link_id, dimension, value, is_bot);


--
-- Name: visits visits_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.visits
    ADD CONSTRAINT visits_pkey PRIMARY KEY (id);


--
-- Name: link_tags_tag_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX link_tags_tag_id_idx ON public.link_tags USING btree (tag_id);


--
-- Name: link_tree_items_link_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX link_tree_items_link_id_idx ON public.link_tree_items USING btree (link_id);


--
-- Name: link_tree_items_tree_position_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX link_tree_items_tree_position_key ON public.link_tree_items USING btree (tree_id, "position");


--
-- Name: links_domain_slug_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX links_domain_slug_key ON public.links USING btree (domain_id, slug);


--
-- Name: links_listed_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX links_listed_idx ON public.links USING btree (domain_id) WHERE listed;


--
-- Name: links_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX links_status_idx ON public.links USING btree (status);


--
-- Name: qr_codes_link_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX qr_codes_link_id_idx ON public.qr_codes USING btree (link_id);


--
-- Name: rules_link_position_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX rules_link_position_key ON public.rules USING btree (link_id, "position");


--
-- Name: visit_counts_link_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX visit_counts_link_idx ON public.visit_counts USING btree (link_id);


--
-- Name: visit_days_dimension_day_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX visit_days_dimension_day_idx ON public.visit_days USING btree (dimension, day);


--
-- Name: visit_days_domain_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX visit_days_domain_idx ON public.visit_days USING btree (domain_id, dimension, day);


--
-- Name: visit_days_link_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX visit_days_link_idx ON public.visit_days USING btree (link_id, dimension, day);


--
-- Name: visits_analytics_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX visits_analytics_idx ON public.visits USING btree (visited_at DESC NULLS LAST, is_bot, platform, link_id, domain_id, os, browser, referer_host, slug_requested, utm_source, utm_medium, utm_campaign, utm_content, utm_term, device_type);


--
-- Name: visits_domain_visited_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX visits_domain_visited_idx ON public.visits USING btree (domain_id, visited_at DESC NULLS LAST);


--
-- Name: visits_link_visited_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX visits_link_visited_idx ON public.visits USING btree (link_id, visited_at DESC NULLS LAST);


--
-- Name: visits_orphan_visited_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX visits_orphan_visited_idx ON public.visits USING btree (visited_at DESC NULLS LAST) WHERE (link_id IS NULL);


--
-- Name: visits_visited_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX visits_visited_id_idx ON public.visits USING btree (visited_at DESC, id DESC);


--
-- Name: links links_purge_rollup; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER links_purge_rollup AFTER DELETE ON public.links FOR EACH ROW EXECUTE FUNCTION public.orphan_visit_rollups();


--
-- Name: visits visits_rollup; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER visits_rollup AFTER INSERT ON public.visits FOR EACH ROW EXECUTE FUNCTION public.record_visit_rollup();


--
-- Name: link_tags link_tags_link_id_links_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.link_tags
    ADD CONSTRAINT link_tags_link_id_links_id_fk FOREIGN KEY (link_id) REFERENCES public.links(id) ON DELETE CASCADE;


--
-- Name: link_tags link_tags_tag_id_tags_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.link_tags
    ADD CONSTRAINT link_tags_tag_id_tags_id_fk FOREIGN KEY (tag_id) REFERENCES public.tags(id) ON DELETE RESTRICT;


--
-- Name: link_tree_items link_tree_items_link_id_links_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.link_tree_items
    ADD CONSTRAINT link_tree_items_link_id_links_id_fk FOREIGN KEY (link_id) REFERENCES public.links(id) ON DELETE CASCADE;


--
-- Name: link_tree_items link_tree_items_tree_id_links_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.link_tree_items
    ADD CONSTRAINT link_tree_items_tree_id_links_id_fk FOREIGN KEY (tree_id) REFERENCES public.links(id) ON DELETE CASCADE;


--
-- Name: link_trees link_trees_link_id_links_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.link_trees
    ADD CONSTRAINT link_trees_link_id_links_id_fk FOREIGN KEY (link_id) REFERENCES public.links(id) ON DELETE CASCADE;


--
-- Name: links links_domain_id_domains_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.links
    ADD CONSTRAINT links_domain_id_domains_id_fk FOREIGN KEY (domain_id) REFERENCES public.domains(id) ON DELETE RESTRICT;


--
-- Name: qr_codes qr_codes_link_id_links_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.qr_codes
    ADD CONSTRAINT qr_codes_link_id_links_id_fk FOREIGN KEY (link_id) REFERENCES public.links(id) ON DELETE CASCADE;


--
-- Name: rules rules_link_id_links_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.rules
    ADD CONSTRAINT rules_link_id_links_id_fk FOREIGN KEY (link_id) REFERENCES public.links(id) ON DELETE CASCADE;


--
-- Name: visit_counts visit_counts_domain_id_domains_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.visit_counts
    ADD CONSTRAINT visit_counts_domain_id_domains_id_fk FOREIGN KEY (domain_id) REFERENCES public.domains(id) ON DELETE CASCADE;


--
-- Name: visit_days visit_days_domain_id_domains_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.visit_days
    ADD CONSTRAINT visit_days_domain_id_domains_id_fk FOREIGN KEY (domain_id) REFERENCES public.domains(id) ON DELETE CASCADE;


--
-- Name: visits visits_domain_id_domains_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.visits
    ADD CONSTRAINT visits_domain_id_domains_id_fk FOREIGN KEY (domain_id) REFERENCES public.domains(id) ON DELETE CASCADE;


--
-- Name: visits visits_link_id_links_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.visits
    ADD CONSTRAINT visits_link_id_links_id_fk FOREIGN KEY (link_id) REFERENCES public.links(id) ON DELETE CASCADE;


--
-- PostgreSQL database dump complete
--

\unrestrict linq

