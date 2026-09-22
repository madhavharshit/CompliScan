/* ============================================================
   CompliScan — PCR 2011 rules catalog (reference data only).
   Consumed by static/supervise/dashboard.js (vRules).
   verify: direct = OCR engine checks it · assisted = OCR screens,
   officer confirms · guard = scope skip-logic · none = not via photos.
   ============================================================ */
window.PCR_RULES_CATALOG = [
  {
    id: "mandatory",
    title: "Core Mandatory Declarations",
    ref: "Rule 6",
    intro: "Every retail package must carry these declarations plainly and conspicuously. Fully checked by the OCR engine.",
    rules: [
      { ref: "Rule 6(1)(a)", title: "Manufacturer / packer / importer", sub: "Name and address — qualifying words decide liability", desc: "Name and address of the manufacturer; of both manufacturer and packer where different; of the importer for imported packs. A bare company name with no 'manufactured by / packed by' is presumed to be the manufacturer.", verify: "direct", code: "manufacturer · address" },
      { ref: "Rule 6(1)(b)", title: "Generic / common name", sub: "What the commodity is; every item in multi-product packs", desc: "Common or generic name of the commodity. Packs with more than one product must name each product with its number or quantity.", verify: "direct", code: "product_name" },
      { ref: "Rule 6(1)(c)", title: "Net quantity", sub: "Standard unit of weight, measure or number", desc: "Net quantity in standard units — weight/measure excluding wrapper, or count where sold by number. Unit-class and formatting rules live under Rules 11–13.", verify: "direct", code: "net_quantity" },
      { ref: "Rule 6(1)(d)", title: "Month and year", sub: "Manufacture / pre-pack / import — words or numerals", desc: "Month and year of manufacture, pre-packing or import. Exempt: bidis, incense sticks, 14.2kg/5kg PSU LPG cylinders; seeds and cosmetics follow their own statutes.", verify: "direct", code: "date" },
      { ref: "Rule 6(1)(e)", title: "Retail sale price (MRP)", sub: "Single MRP, inclusive of all taxes", desc: "MRP printed as 'Maximum/Max retail price Rs … inclusive of all taxes'. One consistent MRP across all faces — the engine flags cross-image MRP conflicts. Exempt: bidis, APM-priced LPG cylinders.", verify: "direct", code: "mrp · MRP_CONFLICT" },
      { ref: "Rule 6(2)", title: "Consumer-care contact", sub: "Person or office for complaints", desc: "Name, address, telephone number and email (if available) of the person or office contactable on consumer complaints.", verify: "direct", code: "consumer_care" },
      { ref: "Rule 6(5)", title: "Multi-component packs", sub: "Declarations on the main package", desc: "Components packed in two or more units and sold as one commodity must carry the Rule 6(1) declarations on the main package plus information about the accompanying packs (or on each pack with a pointer on the main pack).", verify: "assisted", code: null },
      { ref: "Rule 6(3)–(4)", title: "Sticker rule", sub: "No stickers altering mandatory declarations", desc: "Individual stickers may not alter or supply mandatory declarations — except a sticker lowering the MRP, which must not cover the printed MRP. Engine flags duplicate MRP regions; officer confirms sticker vs print.", verify: "assisted", code: "mrp" },
    ],
  },
  {
    id: "quantity",
    title: "Quantity, Units & Standard Pack Sizes",
    ref: "Rules 5, 11, 12, 13 · Schedules 2, 3, 4",
    intro: "How the quantity must be expressed and which pack sizes are legal. Text-level checks — fully automatable.",
    rules: [
      { ref: "Rule 5 + Second Schedule", title: "Standard pack sizes", sub: "Commodity must use a scheduled quantity", desc: "Scheduled commodities (baby food, biscuits, tea, salt, soaps, cement, edible oils, …) must be packed in the listed quantities. Note: the 'non-standard size' labelling proviso stood withdrawn from 01.07.2012 — verify current text before enforcement.", verify: "direct", code: "net_quantity" },
      { ref: "Rule 11 + Third Schedule", title: "'When packed' qualifier", sub: "Only soaps, lotions and non-milk creams", desc: "Quantity may be qualified by 'when packed' only for commodities likely to vary significantly (Third Schedule). Anything else carrying the qualifier is a violation.", verify: "direct", code: "net_quantity" },
      { ref: "Rule 12", title: "Manner of quantity declaration", sub: "Accurate units; no misleading words", desc: "Quantity in the unit giving accurate information; dimensions/count added where needed. Must not contain 'minimum', 'not less than', 'average', 'about', 'approximately' or similar.", verify: "direct", code: "net_quantity" },
      { ref: "Rule 13", title: "Statement of units", sub: "SI only — g/kg, ml/L, cm/m, N/U", desc: "Sub-kg in grams, sub-litre in millilitres, etc. No dozen/score/gross. SI system only; items sold by number use symbol N or U.", verify: "direct", code: "net_quantity" },
      { ref: "Fourth Schedule", title: "Unit exceptions lookup", sub: "Per-commodity allowed modes", desc: "Table of commodities that may use weight, volume or number (e.g. edible oils weight-or-volume, garments number, LPG weight). Used to validate the declared unit for the product type.", verify: "direct", code: "net_quantity" },
    ],
  },
  {
    id: "presentation",
    title: "Display Panel, Legibility & Language",
    ref: "Rules 7, 8, 9, 10",
    intro: "How declarations must appear. The engine screens these visually; the officer confirms measurements.",
    rules: [
      { ref: "Rule 7 + Tables I–II", title: "Minimum numeral / letter heights", sub: "1–6 mm depending on pack size", desc: "Numeral height scales with net quantity (e.g. up to 200g/ml → 1mm, above 500g/ml → 4mm); letters ≥1mm (≥2mm embossed). Engine proxies with text-height-px readability scoring — true mm needs a scale reference, so this stays REVIEW.", verify: "assisted", code: "readability · photo-quality" },
      { ref: "Rule 8", title: "Declarations on the principal display panel", sub: "Clear space around the quantity declaration", desc: "All declarations on the principal display panel, with the quantity surrounded by clear space (≥1 numeral-height above/below, ≥2× to the sides). Multi-image coverage helps; officer confirms panel geometry.", verify: "assisted", code: "readability" },
      { ref: "Rule 9", title: "Manner of declaration", sub: "Legible, contrasting, correct language", desc: "Legible and prominent; MRP and net-quantity numerals in contrasting colour; Hindi (Devanagari) or English (others allowed additionally); nothing to be read through liquid contents.", verify: "assisted", code: "readability" },
      { ref: "Rule 10", title: "Complete address format", sub: "Street + city/state or PIN", desc: "Postal address of the factory, else street/number plus city and state or PIN so a consumer can locate the maker, packer or importer. Parsed from extracted text.", verify: "direct", code: "address" },
    ],
  },
  {
    id: "products",
    title: "Product-Specific Dimension Declarations",
    ref: "Rule 6(1)(f) · Rules 14, 15, 16, 17",
    intro: "Extra declarations for specific goods. Checked when the product type is identified.",
    rules: [
      { ref: "Rule 6(1)(f)", title: "Dimensions where relevant", sub: "Each different piece declared", desc: "Where the commodity's size is relevant, its dimensions — and each different piece's dimensions — must be declared.", verify: "assisted", code: null },
      { ref: "Rule 14", title: "Fabrics & household textiles", sub: "Count + finished dimensions", desc: "Bed-sheets, dhotis, sarees, towels, napkins and the like: number of pieces plus finished dimensions; per-piece MRP and dimensions where sizes differ, also marked on each piece.", verify: "assisted", code: null },
      { ref: "Rule 15", title: "Dimension/weight-linked pricing", sub: "Declare the price-linked attribute", desc: "Where dimensions, weight or a combination drives the price, the quantity declaration must include those dimensions/weights.", verify: "assisted", code: null },
      { ref: "Rule 16", title: "Sheet packs", sub: "Usable-sheet count + dimensions", desc: "Aluminium foil, tissues, waxed/toilet paper and similar: number of usable sheets plus the dimensions of each sheet.", verify: "assisted", code: null },
      { ref: "Rule 17", title: "Container-type goods", sub: "Count + L×W×depth / diameter", desc: "Bags, boxes, cups, pans and similar sold as containers: number of units followed by linear dimensions (bags), L×W×depth (rectangular) or diameter + depth (round).", verify: "assisted", code: null },
    ],
  },
  {
    id: "scope",
    title: "Scope, Wholesale, Import & Exemptions",
    ref: "Rules 3, 4, 24, 25, 26",
    intro: "Which packs the rules apply to. Used as skip-logic guards before verdicting.",
    rules: [
      { ref: "Rule 3", title: "Chapter II applicability", sub: "Retail packs up to 25 kg / 25 L", desc: "Chapter II does not apply above 25kg/25L (cement/fertilizer bags to 50kg excepted) or to industrial/institutional packs bought direct from the manufacturer.", verify: "guard", code: null },
      { ref: "Rule 4", title: "No pre-pack without declarations", sub: "The founding requirement", desc: "No commodity may be pre-packed for sale/distribution unless the package bears every declaration these rules require. This is the premise the whole engine enforces.", verify: "direct", code: "all checks" },
      { ref: "Rule 24", title: "Wholesale packages", sub: "Maker + identity + count/quantity", desc: "Wholesale packs must declare manufacturer/importer (or packer), commodity identity, and either the retail-pack count or the net quantity in standard units.", verify: "direct", code: "manufacturer · product_name · net_quantity" },
      { ref: "Rule 25", title: "Export packs sold in India", sub: "Must be re-packed / re-labelled per Chapter II", desc: "An export package sold domestically without Chapter-II re-packing or re-labelling is liable to seizure. Officer asserts pack origin.", verify: "assisted", code: null },
      { ref: "Rule 26", title: "Exempt packs", sub: "≤10g/10ml, fast food, scheduled drugs, bulk agri", desc: "Rules do not apply to ≤10g/10ml packs, restaurant fast food, DPCO drug formulations, or agri produce above 50kg. Applied as exemption guards.", verify: "guard", code: null },
    ],
  },
  {
    id: "physical",
    title: "Weighment, Sampling & Enforcement",
    ref: "Rules 18–23 · Schedules 1, 5, 6, 7",
    intro: "Require scales, opened packs, lots and legal powers. Not verifiable from label photos.",
    rules: [
      { ref: "Rule 18", title: "Dealer obligations & sale price", sub: "No sale above MRP; no price tampering", desc: "Dealers may only stock compliant packs, never sell above MRP, never smudge/alter the printed price; VAT retailers need a class-III weighing machine for consumers. Needs transaction and shop inspection.", verify: "none", code: null },
      { ref: "Rule 19", title: "Inspection at maker/packer premises", sub: "Lot sampling per Fifth Schedule", desc: "Authorised officer draws 32/80-pack samples and tests per the Sixth Schedule method, recording results on Seventh Schedule data sheets. Needs physical access.", verify: "none", code: null },
      { ref: "Rule 20", title: "Seizure & prosecution procedure", sub: "Evidence custody, CrPC disposal", desc: "Seizing sample packs, safe custody, court production and action against maker/packer on short average quantity or missing declarations. Legal procedure, not a label check.", verify: "none", code: null },
      { ref: "Rule 21", title: "Inspection at dealer premises", sub: "Complaint / tampering triggers only", desc: "Dealer-premises quantity tests only on complaint, suspected tampering, or missing declarations; 'when packed' deficiency from environmental causes is not punishable at retail. Needs testing equipment.", verify: "none", code: null },
      { ref: "Rule 22 + First Schedule", title: "Maximum permissible error", sub: "Shortfall tolerance tables", desc: "MPE by declared quantity (e.g. 9% up to 50g, 15g for 500–1000g, 1.5% for 1–10kg; length/area/number percentages). Only meaningful against weighed contents.", verify: "none", code: null },
      { ref: "Rule 23", title: "Deceptive packages", sub: "Exaggerated pack vs contents", desc: "Packs deliberately exaggerating quantity must be repacked/re-labelled or seized. Judging intent and fill vs pack size is a physical inspection call.", verify: "none", code: null },
      { ref: "Schedules 5, 6, 7", title: "Sampling, test method & data sheets", sub: "How officers test and record", desc: "Sample selection, tare/gross/net weighing procedure, volume/length/count verification and Forms A/B data sheets. Field-procedure reference for officers.", verify: "none", code: null },
    ],
  },
  {
    id: "admin",
    title: "Registration & General Provisions",
    ref: "Rules 27–34 · Rule 31",
    intro: "Paperwork and process. Reference only — outside the scanning workflow.",
    rules: [
      { ref: "Rules 27–30", title: "Registration of makers/packers/importers", sub: "₹500 application, public register", desc: "Pre-packers and importers must register name and complete address with the Director/Controller; shorter addresses registrable; state-wise lists circulated for sampling.", verify: "none", code: null },
      { ref: "Rule 31", title: "Advertisements", sub: "Qty font size = MRP font size", desc: "Any ad mentioning the retail price must also declare net quantity/number in the same font size. Applies to ads, not packages.", verify: "none", code: null },
      { ref: "Rules 32–34", title: "Penalties, relaxation, repeal", sub: "Fines, compounding relief, savings", desc: "₹4000 for Rules 27–31 breaches, ₹2000 otherwise; Central Government may relax provisions on compounding/court grounds; 1977 rules repealed with savings.", verify: "none", code: null },
    ],
  },
];
