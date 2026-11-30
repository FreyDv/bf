-- bf (the role the migrations act as) cannot create roles (ADR-091 item 1), so this fails here as it would on bfdb.
CREATE ROLE intruder LOGIN;
