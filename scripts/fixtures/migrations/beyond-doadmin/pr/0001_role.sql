-- doadmin is not a superuser on DigitalOcean (ADR-018), so this fails here as it would on bfdb.
CREATE ROLE intruder SUPERUSER LOGIN;
