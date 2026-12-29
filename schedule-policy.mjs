// Distinct explicit schedule allocation supersedes only the legacy auto-date projection.
export const calendarAutoVisible=alias=>`NOT EXISTS (SELECT 1 FROM public.mvp_settings cp WHERE cp.setting_key='order_calendar_plan_v1:'||${alias}.order_id::text AND CASE WHEN cp.setting_key='order_calendar_plan_v1:'||${alias}.order_id::text THEN (cp.setting_value::jsonb->>'managed')='true' ELSE false END)`;
