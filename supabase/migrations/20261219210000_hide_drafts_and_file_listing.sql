-- Visitors, and anyone calling the database with the public anon key, can read only published
-- projects and testimonials. Admins still read and edit everything through the
-- "Admins can manage ..." policies, which this migration does not touch.
-- The site counts an item as published unless payload.published is false, so the rule matches that.

drop policy if exists "Public can read projects" on public.projects;
drop policy if exists "Public can read published projects" on public.projects;
create policy "Public can read published projects"
on public.projects
for select
to anon, authenticated
using ((payload -> 'published') is distinct from 'false'::jsonb);

drop policy if exists "Public can read testimonials" on public.testimonials;
drop policy if exists "Public can read published testimonials" on public.testimonials;
create policy "Public can read published testimonials"
on public.testimonials
for select
to anon, authenticated
using ((payload -> 'published') is distinct from 'false'::jsonb);

-- Stop the public from listing every file in the portfolio-assets bucket. The bucket stays public,
-- so images keep loading through their /storage/v1/object/public/ links, which do not use these
-- policies. Admins keep read access, which the admin's uploads (upsert) and deletes also need.

drop policy if exists "Public can view portfolio assets" on storage.objects;
drop policy if exists "Admins can read portfolio assets" on storage.objects;
create policy "Admins can read portfolio assets"
on storage.objects
for select
to authenticated
using (bucket_id = 'portfolio-assets' and public.is_admin());
