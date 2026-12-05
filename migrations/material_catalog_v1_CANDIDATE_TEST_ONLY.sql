-- MAT-01 additive candidate. Disposable rehearsal only. No startup migration or live seed.
BEGIN;
DO $gate$
BEGIN
 IF current_database() <> 'vbos_material_ci'
 OR current_setting('vbos.mat01_rehearsal',true) IS DISTINCT FROM 'on'
 OR current_setting('server_version_num')::integer NOT BETWEEN 170000 AND 179999
 THEN RAISE EXCEPTION 'MAT01_DISPOSABLE_PG17_ONLY'; END IF;
END $gate$;
CREATE TABLE IF NOT EXISTS public.mvp_material_authority(
 id smallint PRIMARY KEY CHECK(id=1),
 phase text NOT NULL CHECK(phase IN ('BLOCKED','LEGACY_READ_ONLY','CLEAN')),
 snapshot_sha256 text CHECK(snapshot_sha256 ~ '^[a-f0-9]{64}$'),
 fence_receipt_sha256 text CHECK(fence_receipt_sha256 ~ '^[a-f0-9]{64}$'),
 CHECK(phase<>'CLEAN' OR (snapshot_sha256 IS NOT NULL AND fence_receipt_sha256 IS NOT NULL))
);
INSERT INTO public.mvp_material_authority(id,phase) VALUES(1,'BLOCKED') ON CONFLICT(id) DO NOTHING;
CREATE TABLE IF NOT EXISTS public.mvp_material_imports(
 import_key uuid PRIMARY KEY, source_system text NOT NULL, as_of timestamptz NOT NULL,
 source_sha256 text NOT NULL CHECK(source_sha256 ~ '^[a-f0-9]{64}$'),
 field_manifest jsonb NOT NULL CHECK(jsonb_typeof(field_manifest)='object'),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.mvp_material_sequences(
 year integer PRIMARY KEY CHECK(year BETWEEN 2020 AND 9999),
 last_value bigint NOT NULL CHECK(last_value BETWEEN 0 AND 999999999999)
);
CREATE TABLE IF NOT EXISTS public.mvp_material_identities(
 material_id text PRIMARY KEY CHECK(material_id ~ '^MAT-[0-9]{4}-[0-9]{4,12}$'),
 name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 500),
 base_unit text NOT NULL CHECK(length(btrim(base_unit)) BETWEEN 1 AND 30),
 system_code text, category_code text, product_type text, manufacturing_material text,
 status text NOT NULL CHECK(status IN ('active','archived','redirect')),
 redirect_to text,
 is_canonical boolean GENERATED ALWAYS AS (redirect_to IS NULL) STORED,
 target_is_canonical boolean GENERATED ALWAYS AS (true) STORED,
 revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
 origin text NOT NULL CHECK(length(btrim(origin))>0),
 legacy_record jsonb CHECK(jsonb_typeof(legacy_record)='object'),
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK((status='redirect')=(redirect_to IS NOT NULL)),
 CHECK(redirect_to IS DISTINCT FROM material_id),
 UNIQUE(material_id,base_unit), UNIQUE(material_id,base_unit,is_canonical),
 FOREIGN KEY(redirect_to,base_unit,target_is_canonical)
 REFERENCES public.mvp_material_identities(material_id,base_unit,is_canonical)
);
CREATE TABLE IF NOT EXISTS public.mvp_material_aliases(
 alias_id text PRIMARY KEY, material_id text NOT NULL REFERENCES public.mvp_material_identities,
 original_name text NOT NULL CHECK(length(btrim(original_name)) BETWEEN 1 AND 500),
 lookup_key text NOT NULL CHECK(length(btrim(lookup_key)) BETWEEN 1 AND 500),
 language_code text, origin text NOT NULL, evidence_ref text,
 status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','archived')),
 legacy_record jsonb CHECK(jsonb_typeof(legacy_record)='object')
);
CREATE INDEX IF NOT EXISTS mvp_material_alias_lookup_idx ON public.mvp_material_aliases(lookup_key);
CREATE TABLE IF NOT EXISTS public.mvp_material_specs(
 spec_id text PRIMARY KEY, material_id text NOT NULL REFERENCES public.mvp_material_identities,
 revision integer NOT NULL CHECK(revision>0), origin text NOT NULL,
 legacy_record jsonb CHECK(jsonb_typeof(legacy_record)='object'), UNIQUE(material_id,revision)
);
CREATE TABLE IF NOT EXISTS public.mvp_material_attribute_types(
 attribute_key text NOT NULL, value_type text NOT NULL CHECK(value_type IN ('number','text','boolean')),
 unit text NOT NULL DEFAULT '', PRIMARY KEY(attribute_key,value_type,unit)
);
CREATE TABLE IF NOT EXISTS public.mvp_material_attributes(
 spec_id text NOT NULL REFERENCES public.mvp_material_specs,
 attribute_key text NOT NULL, value_type text NOT NULL, unit text NOT NULL,
 ordinal integer NOT NULL DEFAULT 1 CHECK(ordinal>0),
 confidence text NOT NULL CHECK(confidence IN ('confirmed','proposed','unknown')),
 number_value numeric, text_value text, boolean_value boolean, evidence_ref text,
 PRIMARY KEY(spec_id,attribute_key,ordinal),
 FOREIGN KEY(attribute_key,value_type,unit) REFERENCES public.mvp_material_attribute_types,
 CHECK((confidence='unknown' AND num_nonnulls(number_value,text_value,boolean_value)=0)
 OR (confidence<>'unknown' AND length(btrim(coalesce(evidence_ref,'')))>0
 AND num_nonnulls(number_value,text_value,boolean_value)=1
 AND ((value_type='number' AND number_value IS NOT NULL AND abs(number_value)<1e18)
 OR (value_type='text' AND text_value IS NOT NULL)
 OR (value_type='boolean' AND boolean_value IS NOT NULL))))
);
CREATE TABLE IF NOT EXISTS public.mvp_material_suppliers(
 supplier_id text PRIMARY KEY, name text NOT NULL CHECK(length(btrim(name))>0),
 origin text NOT NULL, external_identity text
);
CREATE TABLE IF NOT EXISTS public.mvp_material_manufacturers(
 manufacturer_id text PRIMARY KEY, name text NOT NULL CHECK(length(btrim(name))>0), origin text NOT NULL
);
CREATE TABLE IF NOT EXISTS public.mvp_material_variants(
 variant_id text PRIMARY KEY, material_id text NOT NULL, base_unit text NOT NULL,
 canonical_only boolean GENERATED ALWAYS AS (true) STORED,
 manufacturer_id text REFERENCES public.mvp_material_manufacturers,
 name text NOT NULL CHECK(length(btrim(name))>0), manufacturer_code text, barcode text,
 origin text NOT NULL, UNIQUE(variant_id,material_id,base_unit),
 FOREIGN KEY(material_id,base_unit,canonical_only)
 REFERENCES public.mvp_material_identities(material_id,base_unit,is_canonical)
);
CREATE TABLE IF NOT EXISTS public.mvp_material_offers(
 offer_id text PRIMARY KEY, supplier_id text NOT NULL REFERENCES public.mvp_material_suppliers,
 variant_id text NOT NULL, material_id text NOT NULL, base_unit text NOT NULL,
 supplier_sku text CHECK(length(btrim(supplier_sku))>0), original_name text NOT NULL, barcode text,
 UNIQUE(supplier_id,supplier_sku), UNIQUE(offer_id,supplier_id,material_id,base_unit),
 FOREIGN KEY(variant_id,material_id,base_unit) REFERENCES public.mvp_material_variants(variant_id,material_id,base_unit)
);
CREATE TABLE IF NOT EXISTS public.mvp_material_pack_versions(
 offer_id text NOT NULL REFERENCES public.mvp_material_offers, revision integer NOT NULL CHECK(revision>0),
 purchase_unit text NOT NULL CHECK(length(btrim(purchase_unit)) BETWEEN 1 AND 30),
 factor numeric NOT NULL CHECK(factor>0 AND factor<1e18 AND scale(factor)<=12),
 evidence_ref text NOT NULL CHECK(length(btrim(evidence_ref))>0),
 effective_from date NOT NULL,
 PRIMARY KEY(offer_id,revision), UNIQUE(offer_id,revision,purchase_unit,factor)
);
CREATE TABLE IF NOT EXISTS public.mvp_material_source_refs(
 ref_id text PRIMARY KEY, material_id text NOT NULL, base_unit text NOT NULL,
 original_card_key text NOT NULL, card_key text NOT NULL CHECK(card_key IN ('WC','WASH','SH','SH+','BATH','JAC','KIT','WM','WMETER','I-HG','INSTALL','BAXI')),
 source_line_id text NOT NULL CHECK(length(btrim(source_line_id))>0),
 original_name text NOT NULL, section text NOT NULL,
 quantity numeric NOT NULL CHECK(quantity>0 AND quantity<1e18 AND scale(quantity)<=12),
 recipe_blob text NOT NULL CHECK(recipe_blob ~ '^[a-f0-9]{40}$'),
 legacy_record jsonb CHECK(jsonb_typeof(legacy_record)='object'),
 UNIQUE(card_key,source_line_id),
 CHECK(original_card_key='SYS:'||card_key OR original_card_key=card_key),
 FOREIGN KEY(material_id,base_unit) REFERENCES public.mvp_material_identities(material_id,base_unit)
);
CREATE TABLE IF NOT EXISTS public.mvp_material_purchases(
 purchase_id uuid PRIMARY KEY, supplier_id text NOT NULL REFERENCES public.mvp_material_suppliers,
 document_number text CHECK(length(btrim(document_number))>0), document_date date NOT NULL,
 currency text NOT NULL CHECK(currency ~ '^[A-Z]{3}$'),
 total numeric NOT NULL CHECK(total>=0 AND total<1e18 AND scale(total)<=12),
 line_count integer NOT NULL CHECK(line_count BETWEEN 1 AND 1000),
 evidence_sha256 text NOT NULL UNIQUE CHECK(evidence_sha256 ~ '^[a-f0-9]{64}$'),
 content_sha256 text NOT NULL CHECK(content_sha256 ~ '^[a-f0-9]{64}$'),
 actor_id text NOT NULL CHECK(length(btrim(actor_id))>0),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(supplier_id,document_date,document_number),
 UNIQUE(purchase_id,supplier_id)
);
CREATE INDEX IF NOT EXISTS mvp_material_purchase_content_idx ON public.mvp_material_purchases(content_sha256);
CREATE TABLE IF NOT EXISTS public.mvp_material_purchase_lines(
 purchase_id uuid NOT NULL, supplier_id text NOT NULL, position integer NOT NULL CHECK(position>0),
 original_name text NOT NULL CHECK(length(btrim(original_name))>0),
 matched_material_id text NOT NULL, canonical_material_id text NOT NULL, base_unit text NOT NULL,
 purchase_unit text NOT NULL CHECK(length(btrim(purchase_unit))>0),
 quantity numeric NOT NULL CHECK(quantity>0 AND quantity<1e18 AND scale(quantity)<=12),
 factor numeric NOT NULL CHECK(factor>0 AND factor<1e18 AND scale(factor)<=12),
 normalized_quantity numeric GENERATED ALWAYS AS (quantity*factor) STORED,
 unit_price numeric CHECK(unit_price>=0 AND unit_price<1e18 AND scale(unit_price)<=12),
 discount numeric CHECK(discount>=0 AND discount<1e18 AND scale(discount)<=12),
 tax numeric CHECK(tax>=0 AND tax<1e18 AND scale(tax)<=12),
 tax_treatment text NOT NULL CHECK(tax_treatment IN ('UNKNOWN','INCLUDED','ADDED','NONE')),
 line_total numeric NOT NULL CHECK(line_total>=0 AND line_total<1e18 AND scale(line_total)<=12),
 offer_id text, pack_revision integer,
 PRIMARY KEY(purchase_id,position),
 FOREIGN KEY(purchase_id,supplier_id) REFERENCES public.mvp_material_purchases(purchase_id,supplier_id),
 FOREIGN KEY(matched_material_id,base_unit) REFERENCES public.mvp_material_identities(material_id,base_unit),
 FOREIGN KEY(canonical_material_id,base_unit) REFERENCES public.mvp_material_identities(material_id,base_unit),
 FOREIGN KEY(offer_id,supplier_id,canonical_material_id,base_unit) REFERENCES public.mvp_material_offers(offer_id,supplier_id,material_id,base_unit),
 FOREIGN KEY(offer_id,pack_revision,purchase_unit,factor) REFERENCES public.mvp_material_pack_versions(offer_id,revision,purchase_unit,factor),
 CHECK((offer_id IS NULL AND pack_revision IS NULL AND factor=1 AND purchase_unit=base_unit)
 OR (offer_id IS NOT NULL AND pack_revision IS NOT NULL)),
 CHECK(tax_treatment<>'NONE' OR tax IS NULL OR tax=0),
 CHECK(tax_treatment<>'INCLUDED' OR tax IS NULL OR tax<=line_total),
 CHECK(unit_price IS NULL OR discount IS NULL OR tax_treatment='UNKNOWN'
 OR (tax_treatment='ADDED' AND tax IS NULL)
 OR line_total=quantity*unit_price-discount+CASE WHEN tax_treatment='ADDED' THEN tax ELSE 0 END)
);
CREATE TABLE IF NOT EXISTS public.mvp_material_requests(
 request_key uuid PRIMARY KEY, actor_id text NOT NULL, operation text NOT NULL CHECK(operation IN ('purchase_commit','catalog_action')),
 payload_sha256 text NOT NULL CHECK(payload_sha256 ~ '^[a-f0-9]{64}$'),
 response jsonb NOT NULL CHECK(jsonb_typeof(response)='object'), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.mvp_material_proposals(
 proposal_id uuid PRIMARY KEY, proposal_type text NOT NULL CHECK(proposal_type IN ('MATERIAL','ALIAS','SPEC','RECIPE_LINK','RECIPE_COMPONENT','RECIPE_NORM','DUPLICATE')),
 material_id text REFERENCES public.mvp_material_identities, card_key text,
 base_revision integer CHECK(base_revision>=0), payload jsonb NOT NULL CHECK(jsonb_typeof(payload)='object'),
 evidence_ref text NOT NULL CHECK(length(btrim(evidence_ref))>0), created_by text NOT NULL,
 status text NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','REJECTED','APPROVED','APPLIED')),
 reviewed_by text, reviewed_at timestamptz,
 CHECK((status='DRAFT' AND reviewed_by IS NULL AND reviewed_at IS NULL)
 OR (status<>'DRAFT' AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL)),
 CHECK(proposal_type NOT LIKE 'RECIPE_%' OR (card_key IS NOT NULL AND base_revision IS NOT NULL))
);
CREATE TABLE IF NOT EXISTS public.mvp_material_catalog_events(
 request_key uuid PRIMARY KEY REFERENCES public.mvp_material_requests,
 action text NOT NULL, entity_id text NOT NULL,
 material_id text REFERENCES public.mvp_material_identities,
 actor_id text NOT NULL, evidence_ref text NOT NULL CHECK(length(btrim(evidence_ref))>0),
 before_state jsonb, after_state jsonb NOT NULL CHECK(jsonb_typeof(after_state)='object'),
 created_at timestamptz NOT NULL DEFAULT now()
);
-- Purchase facts and catalog events are append-only. Activation is NOT part of this file.
CREATE OR REPLACE FUNCTION public.mvp_material_purchase_fence() RETURNS trigger LANGUAGE plpgsql AS $f$
BEGIN
 IF TG_OP <> 'INSERT' THEN RAISE EXCEPTION 'MAT01_IMMUTABLE_PURCHASE'; END IF;
 PERFORM 1 FROM public.mvp_material_authority WHERE id=1 AND phase='CLEAN' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'MAT01_WRITER_BLOCKED'; END IF;
 RETURN NEW;
END $f$;
DROP TRIGGER IF EXISTS mvp_material_purchase_guard ON public.mvp_material_purchases;
CREATE TRIGGER mvp_material_purchase_guard BEFORE INSERT OR UPDATE OR DELETE ON public.mvp_material_purchases FOR EACH ROW EXECUTE FUNCTION public.mvp_material_purchase_fence();
DROP TRIGGER IF EXISTS mvp_material_purchase_line_guard ON public.mvp_material_purchase_lines;
CREATE TRIGGER mvp_material_purchase_line_guard BEFORE INSERT OR UPDATE OR DELETE ON public.mvp_material_purchase_lines FOR EACH ROW EXECUTE FUNCTION public.mvp_material_purchase_fence();
DROP TRIGGER IF EXISTS mvp_material_request_guard ON public.mvp_material_requests;
CREATE TRIGGER mvp_material_request_guard BEFORE INSERT OR UPDATE OR DELETE ON public.mvp_material_requests FOR EACH ROW EXECUTE FUNCTION public.mvp_material_purchase_fence();
DROP TRIGGER IF EXISTS mvp_material_catalog_event_guard ON public.mvp_material_catalog_events;
CREATE TRIGGER mvp_material_catalog_event_guard BEFORE INSERT OR UPDATE OR DELETE ON public.mvp_material_catalog_events FOR EACH ROW EXECUTE FUNCTION public.mvp_material_purchase_fence();
CREATE OR REPLACE FUNCTION public.mvp_material_purchase_balance() RETURNS trigger LANGUAGE plpgsql AS $f$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.mvp_material_purchases p JOIN
 (SELECT count(*) AS n,coalesce(sum(line_total),0) AS total FROM public.mvp_material_purchase_lines WHERE purchase_id=NEW.purchase_id) x
 ON x.n=p.line_count AND x.total=p.total WHERE p.purchase_id=NEW.purchase_id)
 THEN RAISE EXCEPTION 'MAT01_PURCHASE_UNBALANCED'; END IF;
 RETURN NULL;
END $f$;
DROP TRIGGER IF EXISTS mvp_material_purchase_balance_header ON public.mvp_material_purchases;
CREATE CONSTRAINT TRIGGER mvp_material_purchase_balance_header AFTER INSERT ON public.mvp_material_purchases DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.mvp_material_purchase_balance();
DROP TRIGGER IF EXISTS mvp_material_purchase_balance_line ON public.mvp_material_purchase_lines;
CREATE CONSTRAINT TRIGGER mvp_material_purchase_balance_line AFTER INSERT ON public.mvp_material_purchase_lines DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.mvp_material_purchase_balance();
CREATE OR REPLACE VIEW public.mvp_material_price_history AS
 SELECT p.purchase_id,p.supplier_id,p.document_date,p.currency,l.position,l.matched_material_id,l.canonical_material_id,
 l.offer_id,l.base_unit,l.line_total AS price_numerator,l.normalized_quantity AS price_denominator
 FROM public.mvp_material_purchases p JOIN public.mvp_material_purchase_lines l USING(purchase_id);
-- No public grants. Real authority activation, private importer, and rollback executor remain separate gates.
COMMIT;
