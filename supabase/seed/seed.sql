-- ============================================================================
-- LLUVIA — DEVELOPMENT DEMO SEED. Local Supabase only. Never run in production.
-- Every person below is fictional. No real diary content is used anywhere.
--
-- Demo login:  demo@lluvia.test  /  lluvia-demo-2026
-- ============================================================================

do $$
declare
  demo_id uuid := '00000000-0000-4000-8000-00000000d3e0';
  c_rohit uuid := gen_random_uuid();
  c_meera uuid := gen_random_uuid();
  c_amma uuid := gen_random_uuid();
  c_kabir uuid := gen_random_uuid();
  yearly uuid := gen_random_uuid();
  family uuid := gen_random_uuid();
begin
  if exists (select 1 from auth.users where id = demo_id) then
    raise notice 'Demo user already seeded';
    return;
  end if;

  insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change_token_new, email_change
  ) values (
    '00000000-0000-0000-0000-000000000000', demo_id, 'authenticated', 'authenticated',
    'demo@lluvia.test', crypt('lluvia-demo-2026', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"display_name":"Ananya (Demo)"}',
    now(), now(), '', '', '', ''
  );
  -- handle_new_user() has created profile, preferences, workspace and Free plan.

  update public.profiles set onboarding_completed = true where id = demo_id;

  insert into public.recurrence_rules (id, freq) values (yearly, 'yearly');

  insert into public.contacts (id, owner_id, first_name, display_name, relationship_type, phones, emails) values
    (c_rohit, demo_id, 'Rohit', 'Rohit Sharma (Demo)', 'friend', '{"+919800000001"}', '{"rohit.demo@lluvia.test"}'),
    (c_meera, demo_id, 'Meera', 'Meera Iyer (Demo)', 'colleague', '{"+919800000002"}', '{}'),
    (c_amma, demo_id, 'Amma', 'Amma (Demo)', 'family', '{"+919800000003"}', '{}'),
    (c_kabir, demo_id, 'Kabir', 'Kabir Rao (Demo)', 'mentor', '{}', '{"kabir.demo@lluvia.test"}');

  insert into public.contact_source_links (contact_id, source) values
    (c_rohit, 'manual'), (c_meera, 'manual'), (c_amma, 'manual'), (c_kabir, 'manual');

  insert into public.contact_groups (id, owner_id, name) values (family, demo_id, 'Family');
  insert into public.contact_group_members (group_id, contact_id) values (family, c_amma);

  -- Dates are relative to "today" so the dashboard always has upcoming items.
  insert into public.occasions (owner_id, contact_id, kind, title, occasion_date, recurrence_rule_id) values
    (demo_id, c_rohit, 'birthday', 'Rohit''s Birthday', (current_date + 3) - interval '27 years', yearly),
    (demo_id, c_meera, 'custom', 'Meera''s Work Anniversary', (current_date + 12) - interval '3 years', yearly),
    (demo_id, c_amma, 'birthday', 'Amma''s Birthday', (current_date + 26) - interval '58 years', yearly),
    (demo_id, c_kabir, 'birthday', 'Kabir''s Birthday', (current_date + 75) - interval '45 years', yearly);
end;
$$;
