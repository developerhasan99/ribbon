/* eslint-disable react/prop-types -- plain-JS codebase, no PropTypes in use */
import { useCallback, useMemo, useState } from "react";
import {
  Autocomplete,
  Banner,
  BlockStack,
  Box,
  Button,
  ButtonGroup,
  Checkbox,
  ChoiceList,
  Collapsible,
  ColorPicker as PolarisColorPicker,
  Divider,
  Icon,
  InlineGrid,
  InlineStack,
  Popover,
  RangeSlider,
  Select,
  Tabs,
  Tag,
  Text,
  TextField,
  Thumbnail,
  hexToRgb,
  hsbToHex,
  rgbToHsb,
} from "@shopify/polaris";
import {
  ChevronDownIcon,
  ChevronUpIcon,
  DeleteIcon,
  DeliveryIcon,
  DiscountIcon,
  GiftCardIcon,
  ImageIcon,
  PlusIcon,
} from "@shopify/polaris-icons";
import { useAppBridge } from "@shopify/app-bridge-react";
import { DEFAULT_DESIGN, MAX_GOALS, newGoal } from "../../services/offer-settings";
import { REWARD_LABEL, formatMoney } from "../format";
import "./sections.css";

/* ---------------------------------------------------------------- shells */

/** Section shell: heading + subdued description, standard Polaris type. */
function Section({ title, description, children }) {
  return (
    <BlockStack gap="400">
      <BlockStack gap="100">
        <Text as="h2" variant="headingMd">{title}</Text>
        {description ? <Text as="p" variant="bodyMd" tone="subdued">{description}</Text> : null}
      </BlockStack>
      {children}
    </BlockStack>
  );
}

/** Subheading between field groups inside a section. */
function Group({ title, description, children }) {
  return (
    <BlockStack gap="300">
      <Divider />
      <BlockStack gap="050">
        <Text as="h3" variant="headingSm">{title}</Text>
        {description ? <Text as="p" variant="bodySm" tone="subdued">{description}</Text> : null}
      </BlockStack>
      {children}
    </BlockStack>
  );
}

function TwoColumns({ children }) {
  return <InlineGrid columns={{ xs: 1, md: 2 }} gap="400">{children}</InlineGrid>;
}

const localeName = (code) => {
  try {
    return new Intl.DisplayNames(["en"], { type: "language" }).of(code) || code;
  } catch {
    return code;
  }
};
const countryName = (code) => {
  try {
    return new Intl.DisplayNames(["en"], { type: "region" }).of(code) || code;
  } catch {
    return code;
  }
};

/** Tabs across the store's published languages; renders children(locale). */
function LocaleTabs({ locales, children }) {
  const [selected, setSelected] = useState(0);
  if (locales.length <= 1) return children(locales[0]);
  return (
    <BlockStack gap="300">
      <Tabs
        tabs={locales.map((l, i) => ({ id: l, content: i === 0 ? `${localeName(l)} (default)` : localeName(l) }))}
        selected={selected}
        onSelect={setSelected}
        fitted={locales.length <= 4}
      />
      {children(locales[selected])}
    </BlockStack>
  );
}

const PLACEHOLDER_HELP = "Use {amount} for the goal amount with its currency symbol, placed the way the shopper's language expects (65,40 € · $65.40 · 500 kr). Kite's {{MIN_AMOUNT}} {{CURRENCY}} gives the same result. On their own, {{MIN_AMOUNT}} is just the number and {{CURRENCY}} just the symbol.";

/* ------------------------------------------------------------- color field */

const HEX_PATTERN = /^#[0-9a-fA-F]{6}$/;
const hexToHsb = (hex) => rgbToHsb(hexToRgb(HEX_PATTERN.test(hex) ? hex : "#000000"));

/** Hex text field with a swatch that opens Polaris's HSB picker in a popover —
 * the same pattern as color settings in the theme editor. Empty = transparent. */
export function ColorPicker({ label, value, onChange, allowTransparent }) {
  const [open, setOpen] = useState(false);
  const [hsb, setHsb] = useState(() => hexToHsb(value));
  const [lastValue, setLastValue] = useState(value);
  if (value !== lastValue) {
    setLastValue(value);
    if (HEX_PATTERN.test(value) && hsbToHex(hsb) !== value.toLowerCase()) setHsb(hexToHsb(value));
  }
  const pick = useCallback((next) => { setHsb(next); onChange(hsbToHex(next)); }, [onChange]);
  const type = useCallback((next) => { onChange(next); if (HEX_PATTERN.test(next)) setHsb(hexToHsb(next)); }, [onChange]);
  const transparent = !value;
  const swatch = (size) => ({
    width: size, height: size, padding: 0, border: "none", display: "block",
    borderRadius: "var(--p-border-radius-100)", boxShadow: "inset 0 0 0 1px rgba(0, 0, 0, 0.19)",
    background: transparent
      ? "repeating-conic-gradient(#d4d4d4 0% 25%, #fff 0% 50%) 50% / 8px 8px"
      : HEX_PATTERN.test(value) ? value : hsbToHex(hsb),
  });
  const activator = (
    <button type="button" onClick={() => setOpen((o) => !o)} aria-label={`Pick ${label}`} style={{ ...swatch("24px"), cursor: "pointer" }} />
  );
  return (
    <div className="ribbon-color-field">
      <TextField
        label={label}
        value={value}
        onChange={type}
        autoComplete="off"
        placeholder={allowTransparent ? "transparent" : "#000000"}
        suffix={
          <Popover active={open} activator={activator} onClose={() => setOpen(false)} preferredAlignment="right">
            <Box padding="300">
              <BlockStack gap="300">
                <PolarisColorPicker color={hsb} onChange={pick} />
                <TextField label="Hex value" labelHidden value={value} onChange={type} autoComplete="off" prefix={<div style={swatch("20px")} />} />
                {allowTransparent ? <Button size="slim" onClick={() => onChange("")}>Transparent</Button> : null}
              </BlockStack>
            </Box>
          </Popover>
        }
      />
    </div>
  );
}

/** Slider + number box for spacing controls. */
function SliderField({ label, value, onChange, min = 0, max = 40 }) {
  return (
    <RangeSlider
      label={label}
      value={Number(value) || 0}
      min={min}
      max={max}
      onChange={(v) => onChange(Number(v))}
      output
      suffix={
        <div style={{ width: 84 }}>
          <TextField
            label={label}
            labelHidden
            type="number"
            value={String(value ?? 0)}
            onChange={(v) => onChange(Math.max(min, Math.min(max, Number(v) || 0)))}
            suffix="px"
            autoComplete="off"
          />
        </div>
      }
    />
  );
}

/* ---------------------------------------------------------------- general */

export function GeneralSection({ settings, update, ctx }) {
  return (
    <Section title="Progress" description="What the bar measures. Goals unlock as this number grows.">
      <ChoiceList
        title="Progress type"
        choices={[
          { label: "Cart subtotal", value: "subtotal", helpText: "Goals are amounts, e.g. spend 600 kr." },
          { label: "Item quantity", value: "quantity", helpText: "Goals are item counts, e.g. buy 3 items." },
        ]}
        selected={[settings.progress]}
        onChange={([v]) => update({ progress: v })}
      />
      {settings.progress !== "quantity" ? (
        <Group title="Consider subtotal">
          <ChoiceList
            title="Consider subtotal"
            titleHidden
            choices={[
              { label: "Before discount", value: "before", helpText: "Full item prices. Easier to reach and verified exactly at checkout." },
              { label: "After discount", value: "after", helpText: "Cart total after all other discounts (sales, product and order discounts), as shown in the cart." },
            ]}
            selected={[settings.basis]}
            onChange={([v]) => update({ basis: v })}
          />
          {settings.basis === "after" ? (
            <Banner tone="info">
              The bar and gift auto-add use discounted prices. Shopify checks the discount itself against
              full prices, so a customer just under a goal after a code discount can still keep a gift
              that was already added.
            </Banner>
          ) : null}
        </Group>
      ) : null}
      <Group title="Heading" description="A line of text above the bar.">
        <Checkbox
          label="Show heading"
          checked={settings.showHeading !== false}
          onChange={(v) => update({ showHeading: v })}
        />
        {settings.showHeading !== false ? (
          <TwoColumns>
            <TextField
              label={`While goals remain · ${localeName(ctx.locales[0])}`}
              value={settings.remaining?.[ctx.locales[0]] ?? ""}
              onChange={(v) => update({ remaining: { ...settings.remaining, [ctx.locales[0]]: v } })}
              helpText="{amount} = what's left to the next goal."
              autoComplete="off"
            />
            <TextField
              label={`When every goal is reached · ${localeName(ctx.locales[0])}`}
              value={settings.complete?.[ctx.locales[0]] ?? ""}
              onChange={(v) => update({ complete: { ...settings.complete, [ctx.locales[0]]: v } })}
              autoComplete="off"
            />
          </TwoColumns>
        ) : null}
        {ctx.locales.length > 1 ? (
          <Text as="p" variant="bodySm" tone="subdued">Other languages: Translations section.</Text>
        ) : null}
      </Group>
    </Section>
  );
}

/* ------------------------------------------------------------------ goals */

const REWARD_ICON = { gift: GiftCardIcon, free_shipping: DeliveryIcon, order_discount: DiscountIcon };

function GiftCard({ goal, onPick }) {
  const g = goal.gift || {};
  if (!goal.reward.variantId) {
    return (
      <Box padding="300" background="bg-surface-secondary" borderRadius="200">
        <InlineStack align="space-between" blockAlign="center" gap="300">
          <Text as="span" tone="subdued">No gift product chosen yet.</Text>
          <Button icon={PlusIcon} onClick={onPick}>Choose product</Button>
        </InlineStack>
      </Box>
    );
  }
  return (
    <Box padding="300" background="bg-surface-secondary" borderRadius="200">
      <InlineStack align="space-between" blockAlign="center" gap="300" wrap={false}>
        <InlineStack gap="300" blockAlign="center" wrap={false}>
          <Thumbnail source={g.image || ImageIcon} alt="" size="small" />
          <BlockStack gap="0">
            <Text as="span" variant="bodyMd" fontWeight="medium">{g.title || "Gift product"}</Text>
            <Text as="span" variant="bodySm" tone="subdued">
              {g.variantTitle && g.variantTitle !== "Default Title" ? `${g.variantTitle} · ` : ""}
              {g.price != null ? `${g.price} list price · free for the customer` : goal.reward.variantId.split("/").pop()}
            </Text>
          </BlockStack>
        </InlineStack>
        <Button onClick={onPick}>Change</Button>
      </InlineStack>
    </Box>
  );
}

function GoalCard({ goal, index, settings, ctx, onChange, onRemove, open, onToggle }) {
  const shopify = useAppBridge();
  const [showMarkets, setShowMarkets] = useState(Object.keys(goal.thresholds || {}).some((k) => goal.thresholds[k]));
  const type = goal.reward.type;
  const qty = settings.progress === "quantity";
  const set = (patch) => onChange({ ...goal, ...patch });
  const setReward = (patch) => onChange({ ...goal, reward: { ...goal.reward, ...patch } });

  const changeType = (t) => {
    if (t === type) return;
    const fresh = newGoal([], t);
    onChange({ ...goal, reward: fresh.reward, message: goal.message || fresh.message, gift: undefined });
  };

  const pickGift = async () => {
    const sel = await shopify.resourcePicker({
      type: "product",
      multiple: false,
      action: "select",
      filter: { draft: false, archived: false, variants: true },
    });
    const product = sel?.[0];
    const variant = product?.variants?.[0];
    if (!product || !variant) return;
    onChange({
      ...goal,
      reward: { ...goal.reward, variantId: variant.id },
      gift: {
        title: product.title,
        variantTitle: variant.title,
        image: product.images?.[0]?.originalSrc || "",
        price: variant.price != null ? formatMoney(variant.price, ctx.currency, { decimals: 2 }) : null,
      },
    });
  };

  const thresholdText = qty ? `${goal.threshold} items` : formatMoney(goal.threshold, ctx.currency);

  return (
    <Box borderColor="border" borderWidth="025" borderRadius="300" background="bg-surface">
      <div className="ribbon-goal-header">
        <Box padding="300" paddingInlineStart="400">
          <InlineStack align="space-between" blockAlign="center" gap="300" wrap={false}>
            <button type="button" className="ribbon-goal-toggle" onClick={onToggle} aria-expanded={open}>
              {/* align="start": InlineStack's align is a CSS var, so it would inherit the outer space-between */}
              <InlineStack align="start" gap="300" blockAlign="center" wrap={false}>
                <Box background="bg-surface-secondary" borderRadius="200" padding="150">
                  <Icon source={REWARD_ICON[type]} tone="base" />
                </Box>
                <BlockStack gap="0">
                  <Text as="span" variant="headingSm">Goal {index + 1} · {REWARD_LABEL[type]}</Text>
                  <Text as="span" variant="bodySm" tone="subdued">
                    {qty ? "Buy" : "Spend"} {thresholdText}
                    {type === "gift" && goal.gift?.title ? ` → ${goal.gift.title}` : ""}
                    {type !== "gift" ? ` → ${goal.reward.valueType === "fixed" ? formatMoney(goal.reward.value, ctx.currency) : `${goal.reward.value}%`} off` : ""}
                  </Text>
                </BlockStack>
              </InlineStack>
            </button>
            <InlineStack gap="100" blockAlign="center" wrap={false}>
              <Button icon={DeleteIcon} variant="tertiary" tone="critical" accessibilityLabel={`Remove goal ${index + 1}`} onClick={onRemove} />
              <Button icon={open ? ChevronUpIcon : ChevronDownIcon} variant="tertiary" accessibilityLabel={open ? "Collapse" : "Expand"} onClick={onToggle} />
            </InlineStack>
          </InlineStack>
        </Box>
      </div>
      <Collapsible open={open} id={`goal-${goal.id}`} transition={{ duration: "150ms", timingFunction: "ease-in-out" }}>
        <Box padding="400" paddingBlockStart="0">
          <BlockStack gap="400">
            <Divider />
            <TwoColumns>
              <Select
                label="Reward"
                options={[
                  { label: "Free gift", value: "gift" },
                  { label: "Shipping discount", value: "free_shipping" },
                  { label: "Order discount", value: "order_discount" },
                ]}
                value={type}
                onChange={changeType}
              />
              <TextField
                label={qty ? "Minimum items" : "Minimum subtotal"}
                type="number"
                min={0}
                value={String(goal.threshold ?? "")}
                onChange={(v) => set({ threshold: v === "" ? "" : Number(v) })}
                prefix={qty ? undefined : ctx.currency}
                suffix={qty ? "items" : undefined}
                autoComplete="off"
                helpText={qty ? undefined : `In ${ctx.currency}. Other currencies convert at the market rate unless set below.`}
              />
            </TwoColumns>

            {type === "gift" ? <GiftCard goal={goal} onPick={pickGift} /> : (
              <TwoColumns>
                <Select
                  label="Discount type"
                  options={[
                    { label: "Percentage off", value: "percentage" },
                    { label: "Amount off", value: "fixed" },
                  ]}
                  value={goal.reward.valueType || "percentage"}
                  onChange={(v) => setReward({ valueType: v })}
                />
                <TextField
                  label="Discount value"
                  type="number"
                  min={0}
                  value={String(goal.reward.value ?? "")}
                  onChange={(v) => setReward({ value: v === "" ? "" : Number(v) })}
                  suffix={goal.reward.valueType === "fixed" ? ctx.currency : "%"}
                  autoComplete="off"
                  helpText={type === "free_shipping" ? "100% = free shipping on every shipping method." : "Taken off the order subtotal, gifts excluded."}
                />
              </TwoColumns>
            )}

            <TwoColumns>
              <TextField
                label={`Goal title · ${localeName(ctx.locales[0])}`}
                value={goal.label?.[ctx.locales[0]] ?? ""}
                onChange={(v) => set({ label: { ...goal.label, [ctx.locales[0]]: v } })}
                placeholder={qty ? "Buy {amount} and get a free gift" : "Spend {amount} and get a free gift"}
                helpText="Shown under the goal on the bar."
                autoComplete="off"
              />
              <TextField
                label="Cart label"
                value={goal.message ?? ""}
                onChange={(v) => set({ message: v })}
                helpText="Customers see this in the cart and at checkout."
                autoComplete="off"
              />
            </TwoColumns>

            {!qty && ctx.currencies.length ? (
              <BlockStack gap="200">
                <InlineStack>
                  <Button variant="plain" onClick={() => setShowMarkets((s) => !s)} disclosure={showMarkets ? "up" : "down"}>
                    Amounts per currency
                  </Button>
                </InlineStack>
                <Collapsible open={showMarkets} id={`markets-${goal.id}`}>
                  <InlineGrid columns={{ xs: 2, md: 4 }} gap="300">
                    {ctx.currencies.map((c) => (
                      <TextField
                        key={c}
                        label={c}
                        type="number"
                        min={0}
                        value={String(goal.thresholds?.[c] ?? "")}
                        onChange={(v) => set({ thresholds: { ...goal.thresholds, [c]: v } })}
                        placeholder="Auto"
                        autoComplete="off"
                      />
                    ))}
                  </InlineGrid>
                </Collapsible>
              </BlockStack>
            ) : null}

            <Text as="span" variant="bodySm" tone="subdued">Goal id: {goal.id} (stored on orders; keep it stable once live)</Text>
          </BlockStack>
        </Box>
      </Collapsible>
    </Box>
  );
}

export function GoalsSection({ settings, update, ctx }) {
  const goals = settings.goals || [];
  const [openId, setOpenId] = useState(goals[0]?.id ?? null);
  const setGoal = (i, g) => update({ goals: goals.map((x, j) => (j === i ? g : x)) });
  const add = (type) => {
    const g = newGoal(goals, type);
    update({ goals: [...goals, g] });
    setOpenId(g.id);
  };
  return (
    <Section
      title="Goals"
      description="Each goal unlocks a reward. Goals are shown on the bar in order of their threshold, and every unlocked goal applies."
    >
      {goals.length === 0 ? (
        <Box padding="600" background="bg-surface-secondary" borderRadius="300">
          <BlockStack gap="200" inlineAlign="center">
            <Text as="p" variant="headingSm">No goals yet</Text>
            <Text as="p" tone="subdued" alignment="center">Add a free gift, shipping or order discount goal to start.</Text>
          </BlockStack>
        </Box>
      ) : (
        <BlockStack gap="300">
          {goals.map((g, i) => (
            <GoalCard
              key={g.id}
              goal={g}
              index={i}
              settings={settings}
              ctx={ctx}
              open={openId === g.id}
              onToggle={() => setOpenId(openId === g.id ? null : g.id)}
              onChange={(next) => setGoal(i, next)}
              onRemove={() => update({ goals: goals.filter((_, j) => j !== i) })}
            />
          ))}
        </BlockStack>
      )}
      <InlineStack gap="200">
        <ButtonGroup>
          <Button icon={GiftCardIcon} onClick={() => add("gift")} disabled={goals.length >= MAX_GOALS}>Add free gift</Button>
          <Button icon={DeliveryIcon} onClick={() => add("free_shipping")} disabled={goals.length >= MAX_GOALS}>Add shipping discount</Button>
          <Button icon={DiscountIcon} onClick={() => add("order_discount")} disabled={goals.length >= MAX_GOALS}>Add order discount</Button>
        </ButtonGroup>
      </InlineStack>
      {goals.length >= MAX_GOALS ? <Text as="p" variant="bodySm" tone="subdued">An offer can have up to {MAX_GOALS} goals.</Text> : null}
    </Section>
  );
}

/* ------------------------------------------------------------- placement */

export function PlacementSection({ settings, update }) {
  const d = settings.display || {};
  const set = (k, v) => update({ display: { ...d, [k]: v } });
  return (
    <Section title="Placement" description="Where customers see the progress bar. The theme snippet must be added to each place (see Help & Support).">
      <BlockStack gap="200">
        <Checkbox label="Cart page" checked={d.cartPage !== false} onChange={(v) => set("cartPage", v)} helpText='<div data-ribbon-bar data-ribbon-location="page"></div>' />
        <Checkbox label="Side cart" checked={d.sideCart !== false} onChange={(v) => set("sideCart", v)} helpText='<div data-ribbon-bar data-ribbon-location="drawer"></div>' />
        <Checkbox label="Product pages" checked={Boolean(d.productPage)} onChange={(v) => set("productPage", v)} helpText='<div data-ribbon-bar data-ribbon-location="product"></div>' />
      </BlockStack>
    </Section>
  );
}

/* ---------------------------------------------------------------- design */

export function DesignSection({ settings, update }) {
  const d = { ...DEFAULT_DESIGN, ...settings.design };
  const set = (k, v) => update({ design: { ...d, [k]: v } });
  const sizes = ["small", "medium", "large"];
  return (
    <Section title="Design" description="Colors, text size and spacing of the bar. The preview updates as you type.">
      <Group title="Colors">
        <TwoColumns>
          <ColorPicker label="Bar fill" value={d.barFill} onChange={(v) => set("barFill", v)} />
          <ColorPicker label="Bar empty" value={d.barEmpty} onChange={(v) => set("barEmpty", v)} />
          <ColorPicker label="Text color" value={d.text} onChange={(v) => set("text", v)} />
          <ColorPicker label="Icon color" value={d.icon} onChange={(v) => set("icon", v)} />
          <ColorPicker label="Background color" value={d.background} onChange={(v) => set("background", v)} allowTransparent />
          <ColorPicker label="Border color" value={d.border} onChange={(v) => set("border", v)} allowTransparent />
        </TwoColumns>
      </Group>
      <Group title="Goal text size">
        <ButtonGroup variant="segmented">
          {sizes.map((s) => (
            <Button key={s} pressed={d.textSize === s} onClick={() => set("textSize", s)}>
              {s[0].toUpperCase() + s.slice(1)}
            </Button>
          ))}
        </ButtonGroup>
      </Group>
      <Group title="Spacing">
        <SliderField label="Top-bottom spacing" value={d.spacingY} onChange={(v) => set("spacingY", v)} />
        <SliderField label="Left-right padding" value={d.paddingX} onChange={(v) => set("paddingX", v)} />
        <SliderField label="Corner radius" value={d.radius} onChange={(v) => set("radius", v)} />
      </Group>
      <InlineStack>
        <Button onClick={() => update({ design: { ...DEFAULT_DESIGN } })}>Reset to default</Button>
      </InlineStack>
    </Section>
  );
}

/* ---------------------------------------------------------- translations */

export function TranslationsSection({ settings, update, ctx }) {
  const goals = settings.goals || [];
  const setMap = (key, loc, v) => update({ [key]: { ...settings[key], [loc]: v } });
  return (
    <Section
      title="Translations"
      description={`Texts per store language (${ctx.locales.map(localeName).join(", ")}). Empty fields fall back to the default language.`}
    >
      <LocaleTabs locales={ctx.locales}>
        {(loc) => (
          <BlockStack gap="400">
            <Text as="p" variant="bodySm" tone="subdued">{PLACEHOLDER_HELP}</Text>
            {goals.map((g, i) => (
              <TextField
                key={g.id}
                label={`Goal ${i + 1} title · ${REWARD_LABEL[g.reward.type]}`}
                value={g.label?.[loc] ?? ""}
                onChange={(v) => update({ goals: goals.map((x, j) => (j === i ? { ...x, label: { ...x.label, [loc]: v } } : x)) })}
                placeholder={g.label?.[ctx.locales[0]] || ""}
                autoComplete="off"
              />
            ))}
            <Group title="Heading">
              <TwoColumns>
                <TextField label="While goals remain" value={settings.remaining?.[loc] ?? ""} onChange={(v) => setMap("remaining", loc, v)} placeholder={settings.remaining?.[ctx.locales[0]] || ""} autoComplete="off" />
                <TextField label="When every goal is reached" value={settings.complete?.[loc] ?? ""} onChange={(v) => setMap("complete", loc, v)} placeholder={settings.complete?.[ctx.locales[0]] || ""} autoComplete="off" />
              </TwoColumns>
            </Group>
            <Group title="Buttons">
              <TextField label="“Add gift” button (when auto-add is off)" value={settings.addLabel?.[loc] ?? ""} onChange={(v) => setMap("addLabel", loc, v)} placeholder={settings.addLabel?.[ctx.locales[0]] || ""} autoComplete="off" />
            </Group>
          </BlockStack>
        )}
      </LocaleTabs>
    </Section>
  );
}

/* ---------------------------------------------------------- combinations */

export function CombinationsSection({ settings, update }) {
  const c = settings.combinesWith || {};
  const set = (k, v) => update({ combinesWith: { ...c, [k]: v } });
  return (
    <Section title="Discount combinations" description="This offer's rewards can be combined with other discounts of these classes.">
      <BlockStack gap="200">
        <Checkbox label="Order discounts" checked={c.order !== false} onChange={(v) => set("order", v)} />
        <Checkbox label="Product discounts" checked={c.product !== false} onChange={(v) => set("product", v)} />
        <Checkbox label="Shipping discounts" checked={c.shipping !== false} onChange={(v) => set("shipping", v)} />
      </BlockStack>
      <Banner tone="info">Other discounts must allow combining too. Check their combination settings in Discounts.</Banner>
    </Section>
  );
}

/* --------------------------------------------------------------- schedule */

export function ScheduleSection({ settings, update, ctx }) {
  const s = settings.schedule || { mode: "continuous" };
  const set = (patch) => update({ schedule: { ...s, ...patch } });
  return (
    <Section title="Schedule" description={`Times are in the store's time zone (${ctx.timeZone}).`}>
      <ChoiceList
        title="Schedule"
        titleHidden
        choices={[
          { label: "Run continuously", value: "continuous" },
          { label: "Run on a schedule", value: "scheduled" },
        ]}
        selected={[s.mode || "continuous"]}
        onChange={([v]) => set({ mode: v })}
      />
      {s.mode === "scheduled" ? (
        <TwoColumns>
          <TextField label="Start" type="datetime-local" value={s.start || ""} onChange={(v) => set({ start: v })} autoComplete="off" />
          <TextField label="End (optional)" type="datetime-local" value={s.end || ""} onChange={(v) => set({ end: v })} autoComplete="off" helpText="Leave empty to run until you switch it off." />
        </TwoColumns>
      ) : null}
    </Section>
  );
}

/* ------------------------------------------------------------ eligibility */

function TagInput({ tags, onChange }) {
  const [value, setValue] = useState("");
  const add = () => {
    const next = value.split(",").map((t) => t.trim()).filter(Boolean);
    if (next.length) onChange([...new Set([...tags, ...next])]);
    setValue("");
  };
  return (
    <BlockStack gap="200">
      <div onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }}>
        <TextField
          label="Customer tags"
          value={value}
          onChange={setValue}
          placeholder="e.g. VIP"
          helpText="Customers need at least one of these tags (they must be logged in)."
          connectedRight={<Button onClick={add}>Add</Button>}
          autoComplete="off"
        />
      </div>
      {tags.length ? (
        <InlineStack gap="200">
          {tags.map((t) => <Tag key={t} onRemove={() => onChange(tags.filter((x) => x !== t))}>{t}</Tag>)}
        </InlineStack>
      ) : null}
    </BlockStack>
  );
}

function CountryPicker({ codes, available, onChange }) {
  const [input, setInput] = useState("");
  const options = useMemo(() => {
    const q = input.trim().toLowerCase();
    return available
      .map((c) => ({ value: c, label: `${countryName(c)} (${c})` }))
      .filter((o) => !q || o.label.toLowerCase().includes(q))
      .slice(0, 60);
  }, [available, input]);
  return (
    <BlockStack gap="200">
      <Autocomplete
        allowMultiple
        options={options}
        selected={codes}
        onSelect={onChange}
        textField={<Autocomplete.TextField label="Countries" value={input} onChange={setInput} placeholder="Search countries" autoComplete="off" />}
      />
      {codes.length ? (
        <InlineStack gap="200">
          {codes.map((c) => <Tag key={c} onRemove={() => onChange(codes.filter((x) => x !== c))}>{countryName(c)}</Tag>)}
        </InlineStack>
      ) : null}
    </BlockStack>
  );
}

export function EligibilitySection({ settings, update, ctx }) {
  const e = settings.eligibility || { loggedIn: false, tags: [], countries: { mode: "include", codes: [] } };
  const set = (patch) => update({ eligibility: { ...e, ...patch } });
  const countries = e.countries || { mode: "include", codes: [] };
  return (
    <Section title="Customer eligibility" description="Who can unlock this offer. With no rules, every customer can.">
      <Checkbox
        label="Only logged-in customers"
        checked={Boolean(e.loggedIn)}
        onChange={(v) => set({ loggedIn: v })}
      />
      <Group title="Customer tags">
        <TagInput tags={e.tags || []} onChange={(tags) => set({ tags })} />
      </Group>
      <Group title="Countries" description="Based on the customer's selected country (Markets).">
        <Select
          label="Rule"
          labelInline
          options={[
            { label: "Only these countries", value: "include" },
            { label: "Everywhere except these countries", value: "exclude" },
          ]}
          value={countries.mode}
          onChange={(mode) => set({ countries: { ...countries, mode } })}
        />
        <CountryPicker codes={countries.codes || []} available={ctx.countries} onChange={(codes) => set({ countries: { ...countries, codes } })} />
      </Group>
    </Section>
  );
}

/* --------------------------------------------------------------- advanced */

export function AdvancedSection({ settings, update }) {
  return (
    <Section title="Advanced" description="How gifts behave in the cart and at checkout.">
      <BlockStack gap="300">
        <Checkbox
          label="Automatically add free gifts"
          checked={settings.autoAdd !== false}
          onChange={(v) => update({ autoAdd: v })}
          helpText="Off: the bar shows an “Add gift” button under each unlocked gift instead."
        />
        <Checkbox
          label="Hide quantity and remove buttons on gifts"
          checked={settings.lockGifts !== false}
          onChange={(v) => update({ lockGifts: v })}
          helpText="In the cart drawer and cart page. Gifts are always 1 item and Ribbon adds or removes them for the customer."
        />
        <Checkbox
          label="Show a loading overlay while the cart updates"
          checked={settings.loadingOverlay !== false}
          onChange={(v) => update({ loadingOverlay: v })}
          helpText="Covers the cart drawer and cart page with a spinner while a gift is added or removed and the cart redraws."
        />
        <Checkbox
          label="Only give the gift from the highest unlocked goal"
          checked={Boolean(settings.highestGiftOnly)}
          onChange={(v) => update({ highestGiftOnly: v })}
          helpText="Lower gifts are swapped for the higher one when it unlocks."
        />
        <Checkbox
          label="Use as a progress bar only (no discounts)"
          checked={Boolean(settings.widgetOnly)}
          onChange={(v) => update({ widgetOnly: v })}
          helpText="Rewards are shown but not applied. Gifts added to the cart are charged at full price."
        />
      </BlockStack>
      <Group title="Checkout protection">
        <TextField
          label="Message if a gift is no longer earned"
          value={settings.guardMessage ?? ""}
          onChange={(v) => update({ guardMessage: v })}
          helpText="Shown at checkout, e.g. when the customer removed items in another tab. The gift is never charged at full price."
          autoComplete="off"
        />
      </Group>
    </Section>
  );
}
