-- Pure URL matching regression checks; run against a migrated test database.
BEGIN;
DO $$
BEGIN
 ASSERT public.sales_publication_url_key('https://fb.me/AbC?x=1#') = public.sales_publication_url_key('https://fb.me/AbC');
 ASSERT public.sales_publication_url_key('https://fb.me/AbC') <> public.sales_publication_url_key('https://fb.me/abc');
 ASSERT public.sales_publication_url_key('https://www.facebook.com/story.php?story_fbid=123&id=456&rdid=abc#') = public.sales_publication_url_key('https://m.facebook.com/story.php?id=456&story_fbid=123&foo=bar');
 ASSERT public.sales_publication_url_key('https://www.facebook.com/story.php?story_fbid=123') <> public.sales_publication_url_key('https://www.facebook.com/story.php?story_fbid=124');
 ASSERT public.sales_publication_url_key('https://www.facebook.com.evil.test/story.php?story_fbid=123') <> public.sales_publication_url_key('https://www.facebook.com/story.php?story_fbid=123');
 ASSERT NOT has_function_privilege('authenticated','public.sales_publication_url_key(text)','EXECUTE');
 ASSERT NOT has_function_privilege('anon','public.assign_next_sales_agent(uuid,uuid,text)','EXECUTE');
END $$;
ROLLBACK;
