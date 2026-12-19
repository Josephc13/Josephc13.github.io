/* Connection to the Supabase project. Both values are from
 * Supabase Dashboard > Project Settings > API (or "Connect").
 * The anon/publishable key is meant to be public: the database's security rules
 * (supabase/schema.sql) decide what it can do. Never put the service_role/secret key here.
 *
 * Used by the shop pages (_shop/shop.js) and the admin page (admin/).
 * Leave them empty to run the admin page in demo mode (changes stay in this browser).
 */
window.JCA_CONFIG = {
  SUPABASE_URL: 'https://jogvvxdcbavlcvnhmxir.supabase.co',
  SUPABASE_ANON_KEY: 'sb_publishable_e4QgkZ9KKw6jmtyYXu0rqQ_T31i3kjX',
};
