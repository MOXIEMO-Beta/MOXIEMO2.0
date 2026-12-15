-- Grant admin access to the developer account
UPDATE public.profiles
SET is_admin = true
WHERE email = 'santoshnagargoje.virtuoso@gmail.com';
