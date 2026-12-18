-- Running balance totals (see balance_totals in schema.ts). Invariant maintained by the triggers:
--   balance_totals = SUM over live group expenses' payers (+) and splits (-), keyed by the
--   expense's CURRENT group/currency, plus live group settlements (from +, to -).
-- Child triggers apply the parent's current state; the expense trigger moves all of an expense's
-- contributions when its group, currency or liveness changes, so the invariant holds for any
-- order of parent/child writes inside a transaction. Upserts (ON CONFLICT DO UPDATE) fire the
-- UPDATE triggers, so sync's upserts are covered too.
CREATE TABLE `balance_totals` (
	`group_id` text NOT NULL,
	`currency` text NOT NULL,
	`person_id` text NOT NULL,
	`net_minor` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`group_id`, `currency`, `person_id`)
);
--> statement-breakpoint
CREATE TRIGGER bt_payers_ai AFTER INSERT ON expense_payers BEGIN
  INSERT INTO balance_totals (group_id, currency, person_id, net_minor)
  SELECT e.group_id, e.currency, NEW.person_id, NEW.amount_minor FROM expenses e
   WHERE e.id = NEW.expense_id AND e.deleted_at IS NULL AND e.group_id IS NOT NULL
   ON CONFLICT (group_id, currency, person_id) DO UPDATE SET net_minor = net_minor + excluded.net_minor;
END;
--> statement-breakpoint
CREATE TRIGGER bt_payers_ad AFTER DELETE ON expense_payers BEGIN
  INSERT INTO balance_totals (group_id, currency, person_id, net_minor)
  SELECT e.group_id, e.currency, OLD.person_id, -OLD.amount_minor FROM expenses e
   WHERE e.id = OLD.expense_id AND e.deleted_at IS NULL AND e.group_id IS NOT NULL
   ON CONFLICT (group_id, currency, person_id) DO UPDATE SET net_minor = net_minor + excluded.net_minor;
END;
--> statement-breakpoint
CREATE TRIGGER bt_payers_au AFTER UPDATE ON expense_payers BEGIN
  INSERT INTO balance_totals (group_id, currency, person_id, net_minor)
  SELECT e.group_id, e.currency, OLD.person_id, -OLD.amount_minor FROM expenses e
   WHERE e.id = OLD.expense_id AND e.deleted_at IS NULL AND e.group_id IS NOT NULL
   ON CONFLICT (group_id, currency, person_id) DO UPDATE SET net_minor = net_minor + excluded.net_minor;
  INSERT INTO balance_totals (group_id, currency, person_id, net_minor)
  SELECT e.group_id, e.currency, NEW.person_id, NEW.amount_minor FROM expenses e
   WHERE e.id = NEW.expense_id AND e.deleted_at IS NULL AND e.group_id IS NOT NULL
   ON CONFLICT (group_id, currency, person_id) DO UPDATE SET net_minor = net_minor + excluded.net_minor;
END;
--> statement-breakpoint
CREATE TRIGGER bt_splits_ai AFTER INSERT ON expense_splits BEGIN
  INSERT INTO balance_totals (group_id, currency, person_id, net_minor)
  SELECT e.group_id, e.currency, NEW.person_id, -NEW.amount_minor FROM expenses e
   WHERE e.id = NEW.expense_id AND e.deleted_at IS NULL AND e.group_id IS NOT NULL
   ON CONFLICT (group_id, currency, person_id) DO UPDATE SET net_minor = net_minor + excluded.net_minor;
END;
--> statement-breakpoint
CREATE TRIGGER bt_splits_ad AFTER DELETE ON expense_splits BEGIN
  INSERT INTO balance_totals (group_id, currency, person_id, net_minor)
  SELECT e.group_id, e.currency, OLD.person_id, OLD.amount_minor FROM expenses e
   WHERE e.id = OLD.expense_id AND e.deleted_at IS NULL AND e.group_id IS NOT NULL
   ON CONFLICT (group_id, currency, person_id) DO UPDATE SET net_minor = net_minor + excluded.net_minor;
END;
--> statement-breakpoint
CREATE TRIGGER bt_splits_au AFTER UPDATE ON expense_splits BEGIN
  INSERT INTO balance_totals (group_id, currency, person_id, net_minor)
  SELECT e.group_id, e.currency, OLD.person_id, OLD.amount_minor FROM expenses e
   WHERE e.id = OLD.expense_id AND e.deleted_at IS NULL AND e.group_id IS NOT NULL
   ON CONFLICT (group_id, currency, person_id) DO UPDATE SET net_minor = net_minor + excluded.net_minor;
  INSERT INTO balance_totals (group_id, currency, person_id, net_minor)
  SELECT e.group_id, e.currency, NEW.person_id, -NEW.amount_minor FROM expenses e
   WHERE e.id = NEW.expense_id AND e.deleted_at IS NULL AND e.group_id IS NOT NULL
   ON CONFLICT (group_id, currency, person_id) DO UPDATE SET net_minor = net_minor + excluded.net_minor;
END;
--> statement-breakpoint
CREATE TRIGGER bt_expenses_au AFTER UPDATE OF group_id, currency, deleted_at ON expenses
WHEN OLD.group_id IS NOT NEW.group_id OR OLD.currency IS NOT NEW.currency OR OLD.deleted_at IS NOT NEW.deleted_at
BEGIN
  INSERT INTO balance_totals (group_id, currency, person_id, net_minor)
  SELECT OLD.group_id, OLD.currency, c.person_id, -SUM(c.v) FROM (
    SELECT person_id, amount_minor AS v FROM expense_payers WHERE expense_id = OLD.id
    UNION ALL
    SELECT person_id, -amount_minor AS v FROM expense_splits WHERE expense_id = OLD.id
  ) c
   WHERE OLD.deleted_at IS NULL AND OLD.group_id IS NOT NULL
   GROUP BY c.person_id
   ON CONFLICT (group_id, currency, person_id) DO UPDATE SET net_minor = net_minor + excluded.net_minor;
  INSERT INTO balance_totals (group_id, currency, person_id, net_minor)
  SELECT NEW.group_id, NEW.currency, c.person_id, SUM(c.v) FROM (
    SELECT person_id, amount_minor AS v FROM expense_payers WHERE expense_id = NEW.id
    UNION ALL
    SELECT person_id, -amount_minor AS v FROM expense_splits WHERE expense_id = NEW.id
  ) c
   WHERE NEW.deleted_at IS NULL AND NEW.group_id IS NOT NULL
   GROUP BY c.person_id
   ON CONFLICT (group_id, currency, person_id) DO UPDATE SET net_minor = net_minor + excluded.net_minor;
END;
--> statement-breakpoint
CREATE TRIGGER bt_settlements_ai AFTER INSERT ON settlements BEGIN
  INSERT INTO balance_totals (group_id, currency, person_id, net_minor)
  SELECT NEW.group_id, NEW.currency, NEW.from_person_id, NEW.amount_minor WHERE NEW.deleted_at IS NULL AND NEW.group_id IS NOT NULL
  UNION ALL
  SELECT NEW.group_id, NEW.currency, NEW.to_person_id, -NEW.amount_minor WHERE NEW.deleted_at IS NULL AND NEW.group_id IS NOT NULL
   ON CONFLICT (group_id, currency, person_id) DO UPDATE SET net_minor = net_minor + excluded.net_minor;
END;
--> statement-breakpoint
CREATE TRIGGER bt_settlements_ad AFTER DELETE ON settlements BEGIN
  INSERT INTO balance_totals (group_id, currency, person_id, net_minor)
  SELECT OLD.group_id, OLD.currency, OLD.from_person_id, -OLD.amount_minor WHERE OLD.deleted_at IS NULL AND OLD.group_id IS NOT NULL
  UNION ALL
  SELECT OLD.group_id, OLD.currency, OLD.to_person_id, OLD.amount_minor WHERE OLD.deleted_at IS NULL AND OLD.group_id IS NOT NULL
   ON CONFLICT (group_id, currency, person_id) DO UPDATE SET net_minor = net_minor + excluded.net_minor;
END;
--> statement-breakpoint
CREATE TRIGGER bt_settlements_au AFTER UPDATE ON settlements BEGIN
  INSERT INTO balance_totals (group_id, currency, person_id, net_minor)
  SELECT OLD.group_id, OLD.currency, OLD.from_person_id, -OLD.amount_minor WHERE OLD.deleted_at IS NULL AND OLD.group_id IS NOT NULL
  UNION ALL
  SELECT OLD.group_id, OLD.currency, OLD.to_person_id, OLD.amount_minor WHERE OLD.deleted_at IS NULL AND OLD.group_id IS NOT NULL
   ON CONFLICT (group_id, currency, person_id) DO UPDATE SET net_minor = net_minor + excluded.net_minor;
  INSERT INTO balance_totals (group_id, currency, person_id, net_minor)
  SELECT NEW.group_id, NEW.currency, NEW.from_person_id, NEW.amount_minor WHERE NEW.deleted_at IS NULL AND NEW.group_id IS NOT NULL
  UNION ALL
  SELECT NEW.group_id, NEW.currency, NEW.to_person_id, -NEW.amount_minor WHERE NEW.deleted_at IS NULL AND NEW.group_id IS NOT NULL
   ON CONFLICT (group_id, currency, person_id) DO UPDATE SET net_minor = net_minor + excluded.net_minor;
END;
--> statement-breakpoint
INSERT INTO balance_totals (group_id, currency, person_id, net_minor)
SELECT g, c, p, SUM(v) FROM (
  SELECT e.group_id AS g, e.currency AS c, x.person_id AS p, x.amount_minor AS v
    FROM expense_payers x JOIN expenses e ON e.id = x.expense_id WHERE e.deleted_at IS NULL AND e.group_id IS NOT NULL
  UNION ALL
  SELECT e.group_id, e.currency, x.person_id, -x.amount_minor
    FROM expense_splits x JOIN expenses e ON e.id = x.expense_id WHERE e.deleted_at IS NULL AND e.group_id IS NOT NULL
  UNION ALL
  SELECT group_id, currency, from_person_id, amount_minor FROM settlements WHERE deleted_at IS NULL AND group_id IS NOT NULL
  UNION ALL
  SELECT group_id, currency, to_person_id, -amount_minor FROM settlements WHERE deleted_at IS NULL AND group_id IS NOT NULL
) WHERE true GROUP BY g, c, p;
