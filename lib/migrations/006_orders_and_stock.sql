-- ============================================================================
-- Bloomingdew: orders, payments and stock — 006
--
-- !! DEPLOY ORDER !!
--   APPLY THIS MIGRATION BEFORE DEPLOYING THE CODE THAT SHIPS WITH IT.
--   The payment routes now write orders.charged_amount / charged_currency /
--   fx_rate and call decrement_stock_v2() and claim_discount_use(). Deployed
--   against a database without this migration, every order insert fails AFTER
--   the customer has been charged.
--
-- WHY THIS EXISTS
--   1. Nothing stopped the same payment being recorded as two orders (callback
--      refresh, webhook + callback racing, a retried Square request).
--   2. Naira orders stored only the USD total, so Paystack settlements could
--      not be reconciled against orders.
--   3. Square and Paystack sales never reduced stock, and the old
--      decrement_stock() ignores colour and accepts a negative quantity.
--   4. Discount usage was read-then-written, so two simultaneous checkouts
--      could both use the last redemption.
--
-- HOW TO RUN
--   Supabase dashboard -> SQL editor -> paste -> Run. Idempotent; safe to
--   re-run. Section 1 fails loudly if duplicate payment references exist
--   (none did when this was written) — resolve the duplicates, then re-run.
-- ============================================================================


-- ── 1. One order per payment ────────────────────────────────────────────────
-- Partial, because legacy/manual orders have no payment reference and NULLs
-- must stay unconstrained. payment_id holds the provider's reference (Square
-- payment id, Paystack reference, Stripe PaymentIntent id); payment_intent_id
-- holds the Stripe PaymentIntent id or the Square checkout-attempt key.
create unique index if not exists orders_payment_id_unique
  on orders (payment_id)
  where payment_id is not null;

create unique index if not exists orders_payment_intent_id_unique
  on orders (payment_intent_id)
  where payment_intent_id is not null;


-- ── 2. What was actually charged ────────────────────────────────────────────
-- orders.total stays in USD (the base currency every report uses). These
-- record the amount and currency the provider really collected, plus the
-- rate used, so a Naira settlement can be matched to its order.
--   charged_amount   major units of charged_currency (e.g. 152000.00 NGN)
--   fx_rate          units of charged_currency per 1 USD at charge time
alter table orders add column if not exists charged_amount numeric(14,2);
alter table orders add column if not exists charged_currency text;
alter table orders add column if not exists fx_rate numeric;


-- ── 3. Colour-aware, atomic stock decrement ─────────────────────────────────
-- Returns true when the stock row existed and had enough units; false when it
-- did not (nothing is changed in that case — the caller flags the order for
-- review). The `quantity >= p_quantity` guard is what makes two simultaneous
-- sales of the last unit safe: only one UPDATE can match.
create or replace function decrement_stock_v2(
  p_product_id bigint,
  p_size text,
  p_colour_id uuid,
  p_quantity integer
)
returns boolean
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_rows integer;
begin
  -- A zero or negative quantity must never ADD stock (the old function's bug).
  if p_quantity is null or p_quantity <= 0 then
    return false;
  end if;

  update product_size_inventory
     set quantity = quantity - p_quantity
   where product_id = p_product_id
     and size = p_size
     and colour_id is not distinct from p_colour_id
     and quantity >= p_quantity;
  get diagnostics v_rows = row_count;

  if v_rows = 0 then
    return false;
  end if;

  -- Keep the admin list's overall "Stock" number in step.
  update products
     set stock_quantity = coalesce((
           select sum(quantity) from product_size_inventory where product_id = p_product_id
         ), 0)
   where id = p_product_id;

  -- Audit trail. Best-effort: a problem writing the log line must not undo a
  -- real sale's decrement, so it runs in its own exception block.
  begin
    insert into inventory_movements (product_id, size, colour_id, delta, reason)
    values (p_product_id, p_size, p_colour_id, -p_quantity, 'sale');
  exception when others then
    null;
  end;

  return true;
end;
$$;

-- Server (service role) only. Never callable with the public browser key.
revoke all on function decrement_stock_v2(bigint, text, uuid, integer) from public;
revoke all on function decrement_stock_v2(bigint, text, uuid, integer) from anon, authenticated;
grant execute on function decrement_stock_v2(bigint, text, uuid, integer) to service_role;

-- The old function is no longer called by any code path. It ignores colour
-- and a negative quantity adds stock, so take it away from the browser roles.
do $$
begin
  revoke all on function decrement_stock(integer, text, integer) from public;
  revoke all on function decrement_stock(integer, text, integer) from anon, authenticated;
exception when undefined_function then
  null;
end;
$$;


-- ── 4. Atomic discount redemption ───────────────────────────────────────────
-- One statement, so the limit check and the increment cannot be interleaved.
-- Returns true when a redemption was counted; false when the code is unknown
-- or already at max_uses (nothing is changed in that case).
create or replace function claim_discount_use(p_code text)
returns boolean
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_rows integer;
begin
  update discount_codes
     set use_count = use_count + 1
   where code = upper(trim(p_code))
     and (max_uses is null or use_count < max_uses);
  get diagnostics v_rows = row_count;
  return v_rows > 0;
end;
$$;

revoke all on function claim_discount_use(text) from public;
revoke all on function claim_discount_use(text) from anon, authenticated;
grant execute on function claim_discount_use(text) to service_role;
