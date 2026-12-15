-- Allow service_role to manage brand-kit storage objects.
-- Edge functions run with service_role and need to upload logos server-side.
CREATE POLICY "service_role_brand_kit_all"
  ON storage.objects FOR ALL
  TO service_role
  USING (bucket_id = 'brand-kit')
  WITH CHECK (bucket_id = 'brand-kit');
