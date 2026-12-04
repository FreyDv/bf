-- doadmin is not a superuser on DigitalOcean (ADR-053), so this fails here as it would on bfdb.
CREATE ROLE intruder SUPERUSER LOGIN;
