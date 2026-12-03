-- Additive and idempotent; existing provider settings are never overwritten.
INSERT INTO data_sources (name, category, is_enabled)
VALUES ('NASA FIRMS', 'wildfires', TRUE),
       ('Smithsonian GVP', 'volcanoes', TRUE),
       ('VIIRS', 'light pollution', TRUE),
       ('SEDAC', 'population', TRUE)
ON CONFLICT (name) DO NOTHING;
