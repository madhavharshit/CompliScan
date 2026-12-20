(() => {
"use strict";

/* ============================================================
   Constants
   ============================================================ */
const CLOUD_APP = document.body.hasAttribute("data-cloud");
const MAX_PHOTOS = 6;

const FIELD_LABELS = {
  brand: "Brand",
  product_name: "Product name",
  flavour: "Flavour",
  manufacturer: "Manufacturer / packer",
  address: "Address",
  net_quantity: "Net quantity",
  mrp: "MRP",
  date: "Packing / mfg. date",
  consumer_care: "Consumer care",
  country_of_origin: "Country of origin",
  readability: "Readability score",
};

const STORAGE_KEYS = {
  officer: "compliscan.officer",
  history: "compliscan.history",
  settings: "compliscan.settings",
};
function historyKey() {
  return state.officer ? `compliscan.history.${state.officer.id}` : STORAGE_KEYS.history;
}

const RING_CIRCUMFERENCE = 2 * Math.PI * 74;

/* ============================================================
   Tiny utilities
   ============================================================ */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (m) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[m]));
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function fmtDate(iso) {
  try {
    const d = new Date(iso);
    return d.toLocaleString(undefined, {
      day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
    });
  } catch (e) {
    return iso || "—";
  }
}

function readJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (e) {
    return fallback;
  }
}
function writeJSON(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* storage full/unavailable */ }
}

/* ============================================================
   App state
   ============================================================ */
const state = {
  officer: null, // set from the landing-page session on boot
  history: [],
  followups: [],
  pendingParentRun: null, // run_id this scan is a re-visit of
  settings: readJSON(STORAGE_KEYS.settings, { defaultBackend: "auto", assistedAnalysis: true, lastSync: null, lang: "en" }),
  photos: [],   // [{ file, dataUrl, name }] — bulk upload + live capture, max 6
  currentRun: null,    // last /api/scan response
  currentHistoryId: null, // id of the history entry currently being viewed
  resultOrigin: "home", // where to go back to from result screen
  location: null,      // { lat, lng } if geolocation succeeded
  evidenceMode: "original",
  showOcrBoxes: false,
  activeEvidenceField: null,
};

/* ============================================================
   i18n — minimal EN/HI layer for static UI chrome only.
   Dynamic data (products, officer names, dates, server values)
   never passes through t(); unknown keys fall back to EN.
   ============================================================ */
const I18N = {
  en: {},
  hi: {
    // Tab bar + screen headers
    "Home": "होम",
    "History": "इतिहास",
    "Revisit": "रिविज़िट",
    "Profile": "प्रोफ़ाइल",
    "Scan product": "उत्पाद स्कैन करें",
    "Capture product": "उत्पाद कैप्चर करें",
    "Scan history": "स्कैन इतिहास",
    "Follow-up case": "फ़ॉलो-अप केस",
    "Inspection Result": "जाँच परिणाम",
    "Report preview": "रिपोर्ट पूर्वावलोकन",
    // Home
    "Inspection dashboard": "जाँच डैशबोर्ड",
    "Photograph the packaging to check label declarations.": "लेबल पर दी गई जानकारी जाँचने के लिए पैकेट की फ़ोटो लें।",
    "Start inspection": "जाँच शुरू करें",
    "Your activity": "आपकी गतिविधि",
    "Activity period": "गतिविधि की अवधि",
    "This month": "इस महीने",
    "All time": "अब तक",
    "Total scans": "कुल स्कैन",
    "View all": "सभी देखें",
    "No inspections yet": "अभी कोई जाँच नहीं",
    "Your recent scans will appear here.": "आपके हाल के स्कैन यहाँ दिखेंगे।",
    "Quick access": "त्वरित पहुँच",
    "Inspection history": "जाँच का इतिहास",
    "Revisit tracker": "पुनः जाँच ट्रैकर",
    "Capture guide": "फ़ोटो लेने की गाइड",
    "Start with the front of the pack. Include the brand, product name and quantity.": "पहले पैकेट के सामने की फ़ोटो लें। ब्रांड, उत्पाद का नाम और मात्रा शामिल करें।",
    "Take a close-up of the price, dates and manufacturer details on the same pack.": "उसी पैकेट की कीमत, तारीखों और निर्माता की जानकारी की पास से फ़ोटो लें।",
    "Tilt the pack away from glare. Check that small print is in focus before analysis.": "चमक से बचने के लिए पैकेट झुकाएँ। विश्लेषण से पहले देखें कि छोटे अक्षर साफ़ हैं।",
    "Close": "बंद करें",
    "Based on the latest 200 scans.": "नवीनतम 200 स्कैन के आधार पर।",
    "Showing available history only.": "केवल उपलब्ध इतिहास दिखाया जा रहा है।",
    "Unable to load inspections": "जाँच लोड नहीं हो सकीं",
    "Check your connection and try again.": "कनेक्शन जाँचकर फिर कोशिश करें।",
    "Hello": "नमस्ते",
    "Let's keep the market fair today.": "आइए आज बाज़ार को निष्पक्ष रखें।",
    "Acquiring GPS...": "GPS प्राप्त हो रहा है...",
    "GPS unavailable — allow location for heatmap": "GPS अनुपलब्ध — हीटमैप हेतु स्थान की अनुमति दें",
    "Scan a product": "उत्पाद स्कैन करें",
    "Start a new inspection": "नई जाँच शुरू करें",
    "View history": "इतिहास देखें",
    "Past inspections": "पिछली जाँच",
    "Follow-up tracker": "फ़ॉलो-अप ट्रैकर",
    "Quick stats (this month)": "क्विक स्टैट (इस माह)",
    "Scans": "स्कैन",
    "Flagged": "फ़्लैग",
    "Pending": "लंबित",
    "Recent inspections": "हाल की जाँच",
    "No pending inspections": "कोई लंबित जाँच नहीं",
    "No inspections this month": "इस महीने कोई जाँच नहीं",
    "Showing this month only.": "केवल इस महीने की जाँचें दिखाई गई हैं।",
    "No flagged inspections": "कोई चिह्नित जाँच नहीं",
    "Checked the latest 200 inspections.": "नवीनतम 200 जाँच देखी गईं।",
    "Analysis options": "विश्लेषण के विकल्प",
    "{n} enabled": "{n} चालू",
    "Preparing photos…": "फ़ोटो तैयार हो रही हैं…",
    "Follow-ups assigned ({n})": "सौंपे गए फ़ॉलो-अप ({n})",
    "View all {n} follow-ups in History": "सभी {n} फ़ॉलो-अप इतिहास में देखें",
    // Capture
    "Upload photos": "फ़ोटो अपलोड करें",
    "Live capture": "लाइव कैप्चर",
    "Continuous scan": "लगातार स्कैन",
    "Hold still to capture. Turn the same pack for the next view.": "फ़ोटो लेने के लिए स्थिर रखें। अगली फ़ोटो के लिए उसी पैकेट को घुमाएँ।",
    "Choose the clearest of 3 frames": "3 फ़्रेम में से सबसे साफ़ फ़्रेम चुनें",
    "Review photos": "फ़ोटो जाँचें",
    "{n} captured": "{n} फ़ोटो ली गईं",
    "Hold the label still for one second.": "लेबल एक सेकंड तक स्थिर रखें।",
    "Turn the pack or move closer for the next view.": "अगली फ़ोटो के लिए पैकेट घुमाएँ या पास लाएँ।",
    "Turn the pack to show the back label.": "पैकेट घुमाकर पीछे का लेबल दिखाएँ।",
    "Move closer to the date stamp and its heading.": "तारीख और उसके शीर्षक को पास से दिखाएँ।",
    "Preview unavailable. Use Take photo.": "पूर्वावलोकन उपलब्ध नहीं है। फ़ोटो लें बटन दबाएँ।",
    "Photo not added. Check the view or take another photo.": "फ़ोटो नहीं जुड़ी। भाग जाँचें या दूसरी फ़ोटो लें।",
    "Photograph next": "अगली फ़ोटो लें",
    "Add close-up": "क्लोज़-अप जोड़ें",
    "Add photos and reassess": "फ़ोटो जोड़ें और दोबारा जाँचें",
    "Photos kept": "सुरक्षित फ़ोटो",
    "Photos added": "जोड़ी गई फ़ोटो",
    "Previous": "पहले",
    "Now": "अब",
    "Photo limit reached": "फ़ोटो सीमा पूरी हुई",
    "New photos only": "केवल नई फ़ोटो",
    "Duplicate photo skipped.": "दोहराई गई फ़ोटो छोड़ दी गई।",
    "Different EAN-13 detected. Use photos of the same package.": "अलग EAN-13 मिला। उसी पैकेज की फ़ोटो लें।",
    "Inspection changed. Reopen it from History.": "जाँच बदल गई है। इतिहास से फिर खोलें।",
    "Inspection submitted or changed. Reopen it from History.": "जाँच जमा हो गई है या बदल गई है। इतिहास से फिर खोलें।",
    "Compare with Open Food Facts": "Open Food Facts से तुलना करें",
    "For food packages only. Send the barcode number, never the photos, to check the name and quantity.": "केवल खाद्य पैकेज के लिए। नाम और मात्रा जाँचने के लिए सिर्फ़ बारकोड नंबर भेजें, फ़ोटो नहीं।",
    "Package view": "पैकेज का भाग",
    "Unspecified": "चयन करें",
    "Take photo": "फ़ोटो लें",
    "Hold still while we compare frames.": "फ़्रेम की तुलना के दौरान कैमरा स्थिर रखें।",
    "Saving photo…": "फ़ोटो सहेजी जा रही है…",
    "Selected from {n} frames": "{n} फ़्रेम में से चयनित",
    "Clearest preview": "सबसे साफ़ पूर्वावलोकन",
    "Best for this view": "इस भाग की सबसे साफ़ फ़ोटो",
    "Image {n} looks clearest.": "फ़ोटो {n} सबसे साफ़ दिखती है।",
    "Top previews are tied. Check the small print.": "सबसे साफ़ फ़ोटो के अंक बराबर हैं। छोटे अक्षर जाँचें।",
    "No clear preview. Try another photo.": "कोई साफ़ पूर्वावलोकन नहीं मिला। दूसरी फ़ोटो लें।",
    "Some photos could not be compared.": "कुछ फ़ोटो की तुलना नहीं हो सकी।",
    "All selected photos will be sent for analysis.": "सभी चुनी गई फ़ोटो विश्लेषण के लिए भेजी जाएँगी।",
    "Starting camera…": "कैमरा शुरू हो रहा है…",
    "Use device camera": "डिवाइस का कैमरा खोलें",
    "Live preview unavailable. Use your device camera or upload a photo.": "लाइव दृश्य उपलब्ध नहीं है। डिवाइस का कैमरा खोलें या फ़ोटो अपलोड करें।",
    "Low light. Move into brighter light.": "रोशनी कम है। अधिक उजाले में जाएँ।",
    "Possible glare. Tilt the package slightly.": "चमक हो सकती है। पैकेज को थोड़ा झुकाएँ।",
    "Soft focus. Hold steady and focus on the print.": "फ़ोटो धुंधली है। कैमरा स्थिर रखें और अक्षरों पर फ़ोकस करें।",
    "Move closer and centre the label.": "पास आएँ और लेबल बीच में रखें।",
    "Hold steady. Check that the print is readable.": "स्थिर रखें। जाँचें कि अक्षर पढ़ने योग्य हैं।",
    "Start with the front. Include the product name and quantity.": "पहले सामने का भाग लें। उत्पाद का नाम और मात्रा दिखाएँ।",
    "Next, photograph the back with the declarations and barcode.": "अब पीछे की घोषणाओं और बारकोड की फ़ोटो लें।",
    "Check the MRP and date. Add a close-up if needed.": "एमआरपी और तारीख जाँचें। ज़रूरत पर क्लोज़-अप लें।",
    "Tag each photo to track the front and back views.": "सामने और पीछे की फ़ोटो पहचानने के लिए प्रत्येक भाग चुनें।",
    "Duplicate photo skipped": "दोहराई गई फ़ोटो छोड़ दी गई",
    "GPS off": "GPS बंद",
    "Choose up to 6 photos of one pack. Larger photos are sent as 2 MP copies in groups of up to two.": "एक पैकेट की अधिकतम 6 फ़ोटो चुनें। बड़ी फ़ोटो की 2 MP प्रतियाँ एक बार में दो तक भेजी जाएँगी।",
    "View original": "मूल फ़ोटो देखें",
    "Check product name": "उत्पाद का नाम जाँचें",
    "Next photo": "अगली फ़ोटो",
    "Name and quantity": "नाम और मात्रा",
    "MRP and contact": "एमआरपी और संपर्क",
    "Date stamp": "तारीख की मुहर",
    "MFD or PKD": "MFD या PKD",
    "Choose a view for one photo, or upload several together.": "एक फ़ोटो के लिए भाग चुनें या कई फ़ोटो एक साथ जोड़ें।",
    "Reading group {i} of {n}": "कुल {n} में से समूह {i} पढ़ रहे हैं",
    "Photos saved": "सहेजी गई फ़ोटो",
    "Reading photos": "फ़ोटो पढ़ रहे हैं",
    "Keep this screen open until your photos are saved.": "फ़ोटो सहेजे जाने तक इस स्क्रीन को खुला रखें।",
    "Review remaining photos": "बाकी फ़ोटो जाँचें",
    "Photos not confirmed": "इन फ़ोटो की पुष्टि नहीं हुई",
    "Check History before trying again.": "फिर कोशिश करने से पहले इतिहास जाँचें।",
    "Check or replace these photos before adding them to this inspection.": "इन फ़ोटो को इस निरीक्षण में जोड़ने से पहले जाँचें या बदलें।",
    "Not included": "शामिल नहीं",
    "Photos saved so far": "अब तक सहेजी गई फ़ोटो",
    "Finish the preview or turn it off to analyze now.": "पूर्वावलोकन पूरा होने दें या अभी विश्लेषण के लिए इसे बंद करें।",
    "Photo exceeds 10 MB": "फ़ोटो 10 MB से बड़ी है",
    "Could not read photo": "फ़ोटो पढ़ी नहीं जा सकी",
    "Remove photo": "फ़ोटो हटाएँ",
    "Preview unavailable": "पूर्वावलोकन उपलब्ध नहीं",
    "Check that the print is readable.": "जाँचें कि अक्षर पढ़ने योग्य हैं।",
    "QR code detected": "क्यूआर कोड मिला",
    "Barcode check unavailable": "बारकोड जाँच उपलब्ध नहीं",
    "Different EAN-13 codes. Check that all photos show the same product.": "अलग-अलग EAN-13 कोड मिले। जाँचें कि सभी फ़ोटो एक ही उत्पाद की हैं।",
    "Selected photos": "चुनी गई फ़ोटो",
    "Estimated coverage": "अनुमानित कवरेज",
    "Preview label text": "लेबल का पाठ पहले पढ़ें",
    "Compare OCR readings": "OCR रीडिंग की तुलना करें",
    "Reread label regions": "लेबल के हिस्से दोबारा पढ़ें",
    "Read small print and ink stamps": "छोटे अक्षर और स्याही की मुहरें पढ़ें",
    "Ink stamp": "तारीख की मुहर",
    "Manufactured or packed": "निर्माण या पैकिंग",
    "Expiry or best before": "समाप्ति या उपयोग की अंतिम तारीख",
    "Check date labels on the original": "मूल फ़ोटो पर तारीखों के लेबल जाँचें",
    "Read up to five overlapping areas and two extra views of a date stamp. This takes longer. Check suggestions against the original.": "हर फ़ोटो के पाँच तक हिस्से और तारीख की मुहर के दो अतिरिक्त दृश्य पढ़ें। इसमें अधिक समय लगता है। सुझाव मूल फ़ोटो पर जाँचें।",
    "Check the small print against the original photo.": "मूल फ़ोटो पर छोटे अक्षर जाँचें।",
    "Small print": "छोटे अक्षर",
    "Tile OCR": "हिस्सों की OCR",
    "Areas read": "पढ़े गए हिस्से",
    "Multiple dates in one reading": "एक ही रीडिंग में कई तारीखें",
    "No additional values found": "कोई अतिरिक्त मान नहीं मिला",
    "Find missing fields with YOLO (experimental)": "YOLO से छूटे हुए विवरण खोजें (प्रायोगिक)",
    "Look for unread declarations on the scan server. OCR checks the suggested areas within the four-region limit. Review recovered values.": "स्कैन सर्वर पर छूटे हुए विवरण खोजें। OCR सुझाए गए हिस्सों को चार हिस्सों की सीमा के भीतर पढ़ता है। मिले हुए मान जाँचें।",
    "YOLO region OCR": "YOLO के सुझाए हिस्से की OCR",
    "YOLO unavailable": "YOLO उपलब्ध नहीं है",
    "No YOLO region used": "YOLO का कोई सुझाव इस्तेमाल नहीं हुआ",
    "Correct photos for OCR": "OCR के लिए फ़ोटो सुधारें",
    "Check perspective, glare, contrast and text direction on a copy. Extra processing can take longer. The original stays unchanged.": "एक प्रति पर कोण, चमक, कंट्रास्ट और पाठ की दिशा जाँचें। इसमें अधिक समय लग सकता है। मूल फ़ोटो सुरक्षित रहती है।",
    "Photo corrections": "फ़ोटो में सुधार",
    "Corrected copy": "सुधारी हुई प्रति",
    "Corrected copy only": "केवल सुधारी हुई प्रति में",
    "Correction unavailable": "सुधार उपलब्ध नहीं",
    "No correction needed": "सुधार की आवश्यकता नहीं",
    "Perspective": "परिप्रेक्ष्य",
    "Glare reduction": "चमक में कमी",
    "Adaptive contrast": "अनुकूली कंट्रास्ट",
    "Text rotation": "पाठ का घुमाव",
    "Only the corrected copy showed this value. Verify it on the original photo.": "यह मान केवल सुधारी हुई प्रति में मिला। मूल फ़ोटो में जाँचें।",
    "Zoom in on the name, MRP, manufacturing date and net quantity. Up to four extra reads per photo can take longer.": "नाम, एमआरपी, निर्माण तिथि और शुद्ध मात्रा को बड़ा करके पढ़ें। हर फ़ोटो पर चार अतिरिक्त रीडिंग तक का समय लग सकता है।",
    "Region OCR": "चुने हुए हिस्से की OCR",
    "Region only": "केवल चुने हुए हिस्से में",
    "Earlier reading": "पहली रीडिंग",
    "Region unavailable": "हिस्सा पढ़ा नहीं जा सका",
    "No suitable region found": "उपयुक्त हिस्सा नहीं मिला",
    "Weak or ambiguous": "अस्पष्ट या संदिग्ध",
    "Only region OCR found this value. Verify it on the original photo.": "यह मान केवल चुने हुए हिस्से में मिला। मूल फ़ोटो में जाँचें।",
    "The dashed outline shows the reread region. The solid box marks the selected text.": "टूटी रेखा दोबारा पढ़े गए हिस्से को और ठोस रेखा चुने गए पाठ को दिखाती है।",
    "During analysis, read a smaller copy of each photo too. Both readings are saved for review. This can take longer.": "विश्लेषण के दौरान हर फ़ोटो की छोटी प्रति भी पढ़ें। दोनों रीडिंग समीक्षा के लिए सहेजी जाती हैं। इसमें अधिक समय लग सकता है।",
    "OCR readings": "OCR रीडिंग",
    "Differences": "अंतर",
    "Check the printed name on the original photo. Both readings can make the same mistake.": "मूल फ़ोटो पर छपा नाम जाँचें। दोनों रीडिंग में एक ही गलती हो सकती है।",
    "Full photo": "मूल फ़ोटो",
    "Preview copy": "छोटी प्रति",
    "Selected": "चयनित",
    "Both readings agree": "दोनों रीडिंग समान हैं",
    "Readings differ": "रीडिंग अलग हैं",
    "Full photo only": "केवल मूल फ़ोटो",
    "Preview only": "केवल छोटी प्रति",
    "Preview unavailable. Used full OCR.": "पूर्वावलोकन उपलब्ध नहीं है। मूल फ़ोटो की OCR रीडिंग ली गई।",
    "Original readings and field confidence before officer corrections.": "अधिकारी के सुधार से पहले की मूल रीडिंग और विश्वास स्तर।",
    "OCR readings differ. Verify the value against the original photo.": "OCR रीडिंग अलग हैं। मूल फ़ोटो से मान जाँचें।",
    "Only preview OCR found this value. Verify it on the original photo.": "यह मान केवल छोटी प्रति में मिला। मूल फ़ोटो में जाँचें।",
    "Check original photo": "मूल फ़ोटो देखें",
    "The product name matches the photo": "उत्पाद का नाम फ़ोटो से मेल खाता है",
    "Check the product name against the original photo.": "उत्पाद का नाम मूल फ़ोटो से मिलाएँ।",
    "Send smaller copies of selected photos to the OCR service before analysis. Preview readings are temporary.": "विश्लेषण से पहले चुनी गई फ़ोटो की छोटी प्रतियाँ OCR सेवा को भेजें। ये रीडिंग अस्थायी हैं।",
    "OCR preview": "OCR पूर्वावलोकन",
    "Reading label…": "लेबल पढ़ रहे हैं…",
    "Preview unavailable. You can still run full analysis.": "पूर्वावलोकन उपलब्ध नहीं है। पूरा विश्लेषण कर सकते हैं।",
    "No declarations read. Try a close-up.": "कोई घोषणा नहीं पढ़ी गई। क्लोज़-अप लें।",
    "Check these readings against the print. Full analysis checks the originals.": "इन रीडिंग को छपे पाठ से मिलाएँ। पूरा विश्लेषण मूल फ़ोटो की जाँच करता है।",
    "Conflicting readings": "अलग-अलग रीडिंग",
    "Check both labels. Keep all photos for full analysis.": "दोनों लेबल जाँचें। पूरे विश्लेषण के लिए सभी फ़ोटो रखें।",
    "Retry preview": "फिर से पढ़ें",
    "Check declarations": "घोषणाएँ जाँचें",
    "Declaration coverage": "घोषणाओं का कवरेज",
    "Estimates use photo quality and view labels. Edit the visible declarations on each photo. OCR checks the text when you proceed.": "अनुमान फ़ोटो की गुणवत्ता और चुने हुए भाग पर आधारित हैं। हर फ़ोटो में दिख रही घोषणाएँ बदलें। आगे बढ़ने पर OCR पाठ जाँचेगा।",
    "Importer details are printed on the package": "पैकेज पर आयातक का विवरण छपा है",
    "Visible declarations": "दिख रही घोषणाएँ",
    "Suggested from the view. Tick only what you can read in this photo.": "चुने हुए भाग के अनुसार सुझाव हैं। सिर्फ़ वही चुनें जो इस फ़ोटो में पढ़ सकते हैं।",
    "Estimated": "अनुमानित",
    "Marked": "चयनित",
    "Detected": "पता चला",
    "Check quality": "गुणवत्ता जाँचें",
    "Recheck after OCR": "OCR के बाद फिर जाँचें",
    "Ready for analysis": "विश्लेषण के लिए तैयार",
    "Ready to reassess": "फिर जाँचने के लिए तैयार",
    "Officer entry only": "केवल अधिकारी की प्रविष्टि",
    "Check that the MRP, date and small print are visible before proceeding.": "आगे बढ़ने से पहले एमआरपी, तारीख और छोटे अक्षर जाँचें।",
    "Photograph the back. Include the MRP, manufacturer, address and consumer care details.": "पीछे का भाग लें। एमआरपी, निर्माता, पता और उपभोक्ता सेवा विवरण दिखाएँ।",
    "Proceed to reassess the new photos. Other gaps may remain.": "नई फ़ोटो की फिर जाँच करें। अन्य घोषणाएँ अभी भी बाकी हो सकती हैं।",
    "Tag a view or mark what you can read under Visible declarations.": "भाग चुनें या दिख रही घोषणाओं में जो पढ़ सकते हैं उसे चुनें।",
    "Review the selected photos or proceed with gaps.": "चुनी गई फ़ोटो जाँचें या अधूरी जानकारी के साथ आगे बढ़ें।",
    "Try a clearer photo.": "अधिक साफ़ फ़ोटो लें।",
    "{n} gaps in coverage": "कवरेज में {n} घोषणाएँ बाकी",
    "Check the new photo": "नई फ़ोटो जाँचें",
    "Include the country of origin and mark it under Visible declarations.": "मूल देश दिखाएँ और उसे दिख रही घोषणाओं में चुनें।",
    "Proceed to analysis": "विश्लेषण पर जाएँ",
    "Add up to 6 photos of the package — front, back and close-ups of small print.": "पैकेज की अधिकतम 6 फ़ोटो जोड़ें — सामने, पीछे और छोटे अक्षरों के क्लोज़-अप।",
    "Re-visit: capture fresh photos of the same product for follow-up closure.": "रिविज़िट: फ़ॉलो-अप बंद करने के लिए उसी उत्पाद की नई फ़ोटो कैप्चर करें।",
    "Re-visit started — photos will link to the original case": "रिविज़िट शुरू — फ़ोटो मूल केस से जुड़ेंगी",
    "Maximum {n} photos per upload": "प्रति अपलोड अधिकतम {n} फ़ोटो",
    "0 images captured": "0 चित्र कैप्चर हुए",
    "{n} of {total} images selected": "{total} में से {n} चित्र चुने गए",
    "No photos yet — upload or capture up to {n}.": "अभी कोई फ़ोटो नहीं — अधिकतम {n} अपलोड या कैप्चर करें।",
    // Analyzing
    "Enhancing image quality": "छवि की गुणवत्ता बेहतर की जा रही है",
    "Detecting text (OCR)": "टेक्स्ट पहचाना जा रहा है (OCR)",
    "Extracting declarations": "घोषणाएँ निकाली जा रही हैं",
    "Validating against rules": "नियमों से परीक्षण",
    "Finalizing results": "परिणाम अंतिम किए जा रहे हैं",
    "Analyzing product...": "उत्पाद का विश्लेषण हो रहा है...",
    "Extracting text and checking compliance with Legal Metrology rules.": "टेक्स्ट निकाला जा रहा है और विधिक मापशास्त्र नियमों का अनुपालन जाँचा जा रहा है।",
    "Phone photos usually take under a minute. Please keep the app open.": "फ़ोन फ़ोटो आमतौर पर एक मिनट से कम लेती हैं। कृपया ऐप खुला रखें।",
    // Result — tabs / cards / labels
    "Summary": "सारांश",
    "Findings": "निष्कर्ष",
    "Evidence": "प्रमाण",
    "Verified": "सत्यापित",
    "Action needed": "कार्रवाई आवश्यक",
    "Needs review": "समीक्षा आवश्यक",
    "Needs Review": "समीक्षा आवश्यक",
    "Compliant": "अनुपालन",
    "Action Required": "कार्रवाई आवश्यक",
    "Product Identified": "पहचाना गया उत्पाद",
    "Scan Quality": "स्कैन गुणवत्ता",
    "Package Coverage": "पैकेज कवरेज",
    "Image quality": "छवि गुणवत्ता",
    "Text readability": "पाठ की वाचनीयता",
    "OCR confidence": "OCR विश्वास स्तर",
    "Add more photos": "और फ़ोटो जोड़ें",
    "Review Findings": "निष्कर्ष देखें",
    "Generate Report": "रिपोर्ट बनाएँ",
    "All findings are AI-assisted.": "सभी निष्कर्ष AI-सहायता प्राप्त हैं।",
    "Please verify against the current Legal Metrology rules before enforcement action.": "कार्रवाई से पहले वर्तमान विधिक मापशास्त्र नियमों से सत्यापित करें।",
    "Extracted Information": "निकाली गई जानकारी",
    "Original": "मूल",
    "Annotated": "एनोटेटेड",
    "Show OCR boxes": "OCR बॉक्स दिखाएँ",
    "Tap an extracted declaration above to spotlight its evidence. Use OCR boxes to inspect every detected text region.": "प्रमाण देखने के लिए ऊपर निकाली गई घोषणा पर टैप करें। सभी पहचाने गए टेक्स्ट क्षेत्र देखने हेतु OCR बॉक्स उपयोग करें।",
    "Full Image": "पूरी छवि",
    "All Images": "सभी छवियाँ",
    "Add / Retake Images": "छवियाँ जोड़ें / दोबारा लें",
    "Manufacturer / packer": "निर्माता / पैकेर",
    "Manufacturer": "निर्माता",
    "Address": "पता",
    "Product name": "उत्पाद का नाम",
    "Brand": "ब्रांड",
    "Flavour": "स्वाद",
    "confidence": "विश्वास स्तर",
    "Packing / mfg. date": "पैकिंग / निर्माण तिथि",
    "Readability score": "वाचनीयता स्कोर",
    "Net Quantity": "शुद्ध मात्रा",
    "Net quantity": "शुद्ध मात्रा",
    "Follow-up opened": "फ़ॉलो-अप खुला",
    "Officer assigned": "अधिकारी नियुक्त",
    "Accepted by officer": "अधिकारी द्वारा स्वीकृत",
    "Note added to case": "केस में नोट जोड़ा गया",
    "Marked resolved": "हल के रूप में चिह्नित",
    "Case reopened": "केस दोबारा खुला",
    "Escalated": "विचरित किया गया",
    "Case initiated — notice sent": "केस शुरू — नोटिस भेजा गया",
    "Notice sent to enterprise": "उपक्रम को नोटिस भेजा गया",
    "Re-inspection outcome recorded": "पुनः-निरीक्षण परिणाम दर्ज किया गया",
    "Challan issued by supervisor": "अधीक्षक द्वारा चलान जारी",
    "Challan paid": "चलान भुगतान हुआ",
    "Re-visit captured": "रिविज़िट कैप्चर हुआ",
    "MRP": "एमआरपी",
    "Packing date": "पैकिंग तिथि",
    "Consumer care": "उपभोक्ता सहायता",
    "Country of origin": "उत्पत्ति देश",
    "Not detected": "पता नहीं चला",
    "Location unavailable": "स्थान उपलब्ध नहीं",
    "Product name not detected": "उत्पाद का नाम नहीं मिला",
    "Unnamed product": "अनाम उत्पाद",
    "{failed} of {total} checks need attention": "कुल {total} में से {failed} जाँचों पर ध्यान दें",
    "{review} of {total} checks need a second look": "कुल {total} में से {review} जाँचों की द्वितीय समीक्षा चाहिए",
    "All {total} checks passed": "सभी {total} जाँच पास हुईं",
    "Some mandatory declarations are missing or unclear. Review the findings below.": "कुछ अनिवार्य घोषणाएँ छूटी हुईं या अस्पष्ट हैं। नीचे के निष्कर्ष देखें।",
    "Some declarations need officer verification. Review the findings below.": "कुछ घोषणाओं की अधिकारी सत्यापन चाहिए। नीचे के निष्कर्ष देखें।",
    "All mandatory declarations were extracted with sufficient confidence.": "सभी अनिवार्य घोषणाएँ पर्याप्त विश्वास के साथ निकाली गईं।",
    "Good": "अच्छी",
    "Fair": "ठीक",
    "Poor": "खराब",
    "Images are clear and readable": "छवियाँ स्पष्ट और पठनीय हैं",
    "Most images are readable, some could be clearer": "अधिकांश छवियाँ पठनीय हैं, कुछ और स्पष्ट हो सकती हैं",
    "Images are unclear — consider retaking": "छवियाँ अस्पष्ट हैं — दोबारा लेने पर विचार करें",
    "Tip: Avoid glare and shadows on the package for cleaner extraction.": "सुझाव: स्वच्छ निष्कर्षण हेतु पैकेज पर चमक और छाया से बचें।",
    "Tip: Hold the camera steady and fill the frame with the package.": "सुझाव: कैमरा स्थिर रखें और फ़्रेम को पैकेज से भरें।",
    "Tip: Capture right and top views to improve detection of MRP and net quantity.": "सुझाव: एमआरपी और शुद्ध मात्रा की पहचान हेतु दाहिना और ऊपरी दृश्य कैप्चर करें।",
    "Tip: Front and back covers are enough when all declarations are visible.": "सुझाव: सभी घोषणाएँ दिखाई दे रही हों तो सामने और पीछे के कवर पर्याप्त हैं।",
    "Needs Attention": "ध्यान आवश्यक",
    "Review and resolve these issues": "इन समस्याओं की समीक्षा और समाधान करें",
    "Detected with low confidence — officer verification recommended": "कम विश्वास स्तर से पहचाना गया — अधिकारी सत्यापन अनुशंसित",
    "Extracted with sufficient confidence": "पर्याप्त विश्वास स्तर के साथ निकाला गया",
    "Assisted check — confirm each value, correct where wrong.": "सहायता जाँच — हर मूल्य की पुष्टि करें, ग़लत होने पर सुधारें।",
    "{n} of {total} checked": "कुल {total} में से {n} जाँचे गए",
    "Required": "अनिवार्य",
    "Capture needed": "कैप्चर आवश्यक",
    "Unclear": "अस्पष्ट",
    "checked": "जाँचे गए",
    "Confidence": "विश्वास स्तर",
    "officer-checked": "अधिकारी-सत्यापित",
    "Officer-checked": "अधिकारी-सत्यापित",
    "Awaiting review": "समीक्षा हेतु प्रतीक्षित",
    "Detected value:": "पता लगा मूल्य:",
    "No value was extracted from the provided images.": "दिए गए चित्रों से कोई मूल्य नहीं मिला।",
    "Enter correct value": "सही मूल्य दर्ज करें",
    "Value confirmed": "मूल्य पुष्ट किया गया",
    "Saved on device — server sync failed": "डिवाइस पर सहेजा गया — सर्वर सिंक विफल",
    "No images": "कोई चित्र नहीं",
    "No annotated images available.": "एनोटेटेड छवियाँ उपलब्ध नहीं।",
    "No image": "कोई छवि नहीं",
    "No text extracted from this image.": "इस छवि से टेक्स्ट नहीं निकला।",
    "Front": "सामने",
    "Back": "पीछे",
    "Left": "बाएँ",
    "Right": "दाएँ",
    "Top": "ऊपर",
    "Bottom": "नीचे",
    "side": "साइड",
    "Image": "छवि",
    "Photo": "फ़ोटो",
    "photo": "फ़ोटो",
    "photos": "फ़ोटो",
    "accuracy": "सटीकता",
    "not confirmed": "पुष्टि नहीं",
    "captured": "कैप्चर",
    "Updated": "अपडेट किया गया",
    "Review": "समीक्षा",
    "View more": "और देखें",
    "View less": "कम देखें",
    "Capture the {side} side — this result is saved in History.": "{side} साइड कैप्चर करें — यह परिणाम इतिहास में सहेजा गया है।",
    "Starting a new capture — this result is saved in History.": "नई कैप्चर शुरू — यह परिणाम इतिहास में सहेजा गया है।",
    // Report
    "Inspection ID": "जाँच आईडी",
    "Date & time": "दिनांक और समय",
    "Location": "स्थान",
    "Product": "उत्पाद",
    "Inspecting officer": "जाँच अधिकारी",
    "Status": "स्थिति",
    "Violations": "उल्लंघन",
    "Download PDF": "PDF डाउनलोड करें",
    "Submit to supervisor": "अधीक्षक को भेजें",
    "Already submitted to supervisor.": "पहले ही अधीक्षक को भेजी जा चुकी है।",
    "Not yet submitted to your supervisor.": "अभी आपके अधीक्षक को नहीं भेजी गई।",
    "Submitted to supervisor.": "अधीक्षक को भेज दी गई।",
    "Submitting report…": "रिपोर्ट भेजी जा रही है…",
    "Submission not confirmed. Check History before trying again.": "रिपोर्ट भेजने की पुष्टि नहीं हुई। दोबारा कोशिश करने से पहले इतिहास देखें।",
    "Report submitted to supervisor": "रिपोर्ट अधीक्षक को भेजी गई",
    "PDF downloaded": "PDF डाउनलोड हुआ",
    "PDF library unavailable — check your connection.": "PDF लाइब्रेरी अनुपलब्ध — अपना कनेक्शन जाँचें।",
    "Not declared": "घोषित नहीं",
    "Scan failed": "स्कैन विफल",
    "Scan failed — please try again.": "स्कैन विफल — कृपया पुनः प्रयास करें।",
    "Analyzing — please wait for the result": "विश्लेषण जारी — कृपया परिणाम की प्रतीक्षा करें",
    // History / Revisit
    "All": "सभी",
    "Follow-ups": "फ़ॉलो-अप",
    "Notice": "नोटिस",
    "Challan": "चलान",
    "Under review": "समीक्षाधीन",
    "Resolved": "हल हो चुका",
    "No scans yet.": "अभी कोई स्कैन नहीं।",
    "No scans yet — your inspections will appear here.": "अभी कोई स्कैन नहीं — आपकी जाँच यहाँ दिखेंगी।",
    "No follow-ups assigned — you're all clear.": "कोई फ़ॉलो-अप नहीं सौंपा गया — सब ठीक है।",
    "No scans match this filter.": "इस फ़िल्टर से कोई स्कैन मेल नहीं खाता।",
    "No re-visit cases — you're all clear.": "कोई रिविज़िट केस नहीं — सब ठीक है।",
    "No resolved cases yet.": "अभी कोई हल हुआ केस नहीं।",
    "No cases in this stage.": "इस चरण में कोई केस नहीं।",
    "Cases you need to re-visit or have already revisited — open a case to record the outcome.": "जिन केसों का आपको फिर दौरा करना है या किए हैं — परिणाम दर्ज करने हेतु केस खोलें।",
    "Clear history?": "इतिहास साफ़ करें?",
    "Server records remain for your supervisor. This only clears the list on this device.": "अधीक्षक हेतु सर्वर रिकॉर्ड बने रहेंगे। इससे केवल इस डिवाइस की सूची साफ़ होगी।",
    "Clear": "साफ़ करें",
    "History cleared on this device": "इस डिवाइस का इतिहास साफ़ किया गया",
    "Re-visit": "रिविज़िट",
    // Follow-up case
    "Inspection": "जाँच",
    "Scan status": "स्कैन स्थिति",
    "Priority": "प्राथमिकता",
    "priority": "प्राथमिकता",
    "Not set": "निर्धारित नहीं",
    "Case progress": "केस प्रगति",
    "Notice + re-visit": "नोटिस + रिविज़िट",
    "Supervisor review": "अधीक्षक समीक्षा",
    "Challan / legal": "चलान / कानूनी",
    "Closed": "बंद",
    "Not started": "शुरू नहीं हुआ",
    "Notice sent": "नोटिस भेजा गया",
    "Under supervisor review": "अधीक्षक समीक्षाधीन",
    "Challan issued": "चलान जारी किया गया",
    "Legal escalation": "कानूनी विचरण",
    "overdue": "अतिवाहित",
    "left": "शेष",
    "Open": "खुला",
    "Actions": "कार्रवाई",
    "Start re-visit": "रिविज़िट शुरू करें",
    "Open original report": "मूल रिपोर्ट खोलें",
    "Still non-compliant": "अभी भी ग़ैर-अनुपालन",
    "Record the outcome after you have completed the re-visit scan.": "रिविज़िट स्कैन पूरा करने के बाद परिणाम दर्ज करें।",
    "Outcome recording is available once your supervisor issues a notice.": "अधीक्षक द्वारा नोटिस जारी होने के बाद परिणाम दर्ज किया जा सकता है।",
    "Outcome recorded — awaiting supervisor review": "परिणाम दर्ज — अधीक्षक अनुमोदन हेतु प्रतीक्षारत",
    "Awaiting supervisor review": "अधीक्षक अनुमोदन हेतु प्रतीक्षारत",
    "Escalated to legal": "कानूनी विचरण भेजा गया",
    "Case resolved": "केस हल हो गया",
    "Add note": "नोट जोड़ें",
    "e.g. Shopkeeper promised to correct MRP declaration by Friday.": "जैसे: दुकानदार ने शुक्रवार तक एमआरपी घोषणा सुधारने का वादा किया।",
    "Case timeline": "केस टाइमलाइन",
    "No activity on this case yet.": "इस केस पर अभी कोई गतिविधि नहीं।",
    "This case is no longer in your follow-up queue.": "यह केस अब आपके फ़ॉलो-अप कतार में नहीं है।",
    "Note added": "नोट जोड़ा गया",
    "Type a note first": "पहले नोट लिखें",
    "Mark as compliant?": "अनुपालन के रूप में चिह्नित करें?",
    "Mark as still non-compliant?": "अभी भी ग़ैर-अनुपालन चिह्नित करें?",
    "The supervisor will be notified immediately.": "अधीक्षक को तुरंत सूचित किया जाएगा।",
    "Mark": "चिह्नित करें",
    "now compliant": "अब अनुपालन",
    "still non-compliant": "अभी भी ग़ैर-अनुपालन",
    "Outcome": "परिणाम",
    "Follow-up": "फ़ॉलो-अप",
    "Supervisor requested a re-visit.": "अधीक्षक ने रिविज़िट का अनुरोध किया है।",
    "Open case": "केस खोलें",
    "Start Re-visit": "रिविज़िट शुरू करें",
    // Toasts / shared chrome
    "Refreshed": "रीफ़्रेश हुआ",
    "Are you sure?": "क्या आप निश्चित हैं?",
    "Confirm": "पुष्टि करें",
    "Cancel": "रद्द करें",
    "Data synced from server": "सर्वर से डेटा सिंक हुआ",
    "Default OCR engine": "डिफ़ॉल्ट OCR इंजन",
    "Default OCR engine set to": "डिफ़ॉल्ट OCR इंजन सेट किया:",
    "Assisted Analysis": "सहायता विश्लेषण",
    "Simplified findings + manual verification": "सरलीकृत निष्कर्ष + मैनुअल सत्यापन",
    "On — simplified findings + manual verification": "चालू — सरलीकृत निष्कर्ष + मैनुअल सत्यापन",
    "Off — full OCR explanations": "बंद — पूर्ण OCR व्याख्याएँ",
    "Assisted Analysis on": "सहायता विश्लेषण चालू",
    "Assisted Analysis off": "सहायता विश्लेषण बंद",
    "Sync data": "डेटा सिंक करें",
    "Not synced yet": "अभी सिंक नहीं हुआ",
    "Last synced": "अंतिम सिंक",
    "Officer ID:": "अधिकारी आईडी:",
    "Settings": "सेटिंग्स",
    "Help & support": "सहायता और सपोर्ट",
    "For support, contact your district Legal Metrology office.": "सहायता हेतु अपने जिले के विधिक मापशास्त्र कार्यालय से संपर्क करें।",
    "Account": "खाता",
    "Session": "सत्र",
    "Language": "भाषा",
    "Log out": "लॉग आउट",
    "Log out?": "लॉग आउट करें?",
    "You will need to sign in again to continue.": "जारी रखने के लिए फिर साइन इन करना होगा।",
    "New follow-up assigned: {p}": "नया फ़ॉलो-अप सौंपा गया: {p}",
    "Case resolved by supervisor": "अधीक्षक द्वारा केस हल किया गया",
    "Case not found": "केस नहीं मिला",
    "case": "केस",
    "Case": "केस",
    "Action failed": "कार्रवाई विफल",
    "Could not reach the server": "सर्वर से संपर्क नहीं हो सका",
    "Could not load scan details": "स्कैन विवरण लोड नहीं हो सके",
    "Scan details unavailable offline": "ऑफ़लाइन स्कैन विवरण उपलब्ध नहीं",
    "Language set to English": "भाषा अंग्रेज़ी पर सेट की गई",
    "Language set to Hindi": "भाषा हिन्दी पर सेट की गई",
  },
};
let LANG = "en";
function t(s) { return (I18N[LANG] && I18N[LANG][s]) || s; }

// Re-translate static HTML chrome, then repaint the visible screen.
function applyLang(repaint = true) {
  document.documentElement.lang = LANG;
  $$("[data-i18n]").forEach((el) => {
    let key = el.getAttribute("data-i18n");
    if (!key) { key = el.textContent.trim(); el.setAttribute("data-i18n", key); }
    el.textContent = t(key);
  });
  $$("[data-i18n-ph]").forEach((el) => { el.placeholder = t(el.getAttribute("data-i18n-ph")); });
  $$("[data-i18n-aria]").forEach((el) => { el.setAttribute("aria-label", t(el.getAttribute("data-i18n-aria"))); });
  updateLocationUI();
  if (!repaint) return;
  const active = document.querySelector(".screen.active");
  if (!active) return;
  try {
    if (active.id === "screen-home") renderHome();
    if (active.id === "screen-history") renderHistory(_historyFilter || "all");
    if (active.id === "screen-reports") renderReports();
    if (active.id === "screen-profile") renderProfile();
    if (active.id === "screen-followup" && _fuCaseRunId && !_fuOutcomeAnimating) renderFollowupCase();
  } catch (e) { /* keep current view */ }
}

/* ============================================================
   Icons (small inline helpers reused across dynamic renders)
   ============================================================ */
const ICONS = {
  check: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none"><path d="m5 13 4 4L19 7" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  cross: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none"><path d="m6 6 12 12M18 6 6 18" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>',
  warn: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none"><path d="M12 9v4.5M12 17v.01" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><path d="M10.9 4.3 2.7 18a1.8 1.8 0 0 0 1.5 2.7h15.6a1.8 1.8 0 0 0 1.5-2.7L13.1 4.3a1.8 1.8 0 0 0-2.2 0Z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>',
  camera: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none"><path d="M4 8V6a2 2 0 0 1 2-2h2M4 16v2a2 2 0 0 0 2 2h2M20 8V6a2 2 0 0 0-2-2h-2M20 16v2a2 2 0 0 1-2 2h-2" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><circle cx="12" cy="12" r="3" stroke="currentColor" stroke-width="1.7"/></svg>',
  image: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none"><rect x="3" y="4" width="18" height="16" rx="2.4" stroke="currentColor" stroke-width="1.6"/><circle cx="8.3" cy="9.3" r="1.6" stroke="currentColor" stroke-width="1.5"/><path d="m4 17 5-5 3.2 3.2L16 10.5l4 4.5" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>',
  refresh: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none"><path d="M3 12a9 9 0 0 1 15.3-6.4M21 12a9 9 0 0 1-15.3 6.4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M18 3v4h-4M6 21v-4h4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  arrowRight: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none"><path d="M5 12h13m0 0-5-5m5 5-5 5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  note: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none"><path d="M5 4h11l3 3v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M8 10h8M8 14h5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
  clock: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="1.8"/><path d="M12 7v5l3.2 2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  flag: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none"><path d="M6 21V4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M6 5h10l-1.6 3L16 11H6" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>',
  dot: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="6" fill="currentColor"/></svg>',
};

const SIDES = ["front", "back", "left", "right", "top", "bottom"];
const SIDE_LABELS = { front: "Front", back: "Back", left: "Left", right: "Right", top: "Top", bottom: "Bottom" };
const RULE_REFS = {
  manufacturer: "Rule 6(1)(a)", address: "Rule 6(1)(a) · Rule 10", product_name: "Rule 6(1)(b)",
  net_quantity: "Rule 6(1)(c) · Rules 11-13", mrp: "Rule 6(1)(e)", date: "Rule 6(1)(d)",
  consumer_care: "Rule 6(2)", readability: "Rule 7 · Rule 9", "photo-quality": "Rule 7",
};
function ruleRefOf(id) { return RULE_REFS[id] || ""; }
const MINI_RING_C = 2 * Math.PI * 26;

const FIND_ICON_SVGS = {
  product_name: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M7 3h7l5 5v13a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M14 3v5h5" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>',
  manufacturer: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M4 20V10l5 3v-3l5 3V7l5-3v16" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/><path d="M3 20h18" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
  address: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M12 21s7-6.1 7-11a7 7 0 1 0-14 0c0 4.9 7 11 7 11Z" stroke="currentColor" stroke-width="1.7"/><circle cx="12" cy="10" r="2.6" stroke="currentColor" stroke-width="1.6"/></svg>',
  net_quantity: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M20 8.5 12 4 4 8.5v7L12 20l8-4.5v-7Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M4 8.5 12 13l8-4.5M12 13v7" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>',
  mrp: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="m4 4 7-.5L20 12.5 12.5 20 3.5 11 4 4Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><circle cx="9" cy="9" r="1.6" stroke="currentColor" stroke-width="1.5"/></svg>',
  date: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><rect x="4" y="5" width="16" height="15" rx="2.5" stroke="currentColor" stroke-width="1.7"/><path d="M4 10h16M8 3v4M16 3v4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
  consumer_care: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M5 4h4l2 5-2.5 1.5a12 12 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>',
  readability: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M4 8V6a2 2 0 0 1 2-2h2M4 16v2a2 2 0 0 0 2 2h2M20 8V6a2 2 0 0 0-2-2h-2M20 16v2a2 2 0 0 1-2 2h-2" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><circle cx="12" cy="12" r="3" stroke="currentColor" stroke-width="1.7"/></svg>',
};

function findIconFor(id) {
  return FIND_ICON_SVGS[id] || FIND_ICON_SVGS.readability;
}

function imageSide(img) {
  if (img.view) return SIDES.includes(img.view) ? img.view : null;
  const first = String(img.filename || "").toLowerCase().split("_")[0];
  return SIDES.includes(first) ? first : null;
}

function imageLabel(img, idx) {
  const side = imageSide(img);
  return side ? `${t(SIDE_LABELS[side])} ${t("side")}` : `${t("Image")} ${idx + 1}`;
}

function activateResultTab(name) {
  $$(".tab-btn").forEach((b) => b.classList.toggle("active", b.dataset.tab === name));
  $$(".tab-panel").forEach((p) => p.classList.toggle("active", p.id === "tab-" + name));
  requestAnimationFrame(moveTabSlider);
}

function moveTabSlider() {
  const active = $(".result-tabs .tab-btn.active");
  const slider = $("#tab-slider");
  if (!active || !slider) return;
  slider.style.left = active.offsetLeft + "px";
  slider.style.width = active.offsetWidth + "px";
}

let recapture = null;

function canAppend() {
  const entry = currentEntry(), run = state.currentRun;
  return !!entry && !entry.submitted && !!run?.run_id && Number.isInteger(run.revision)
    && run.images.length < Recapture.limit;
}

function retakeFlow(side, target) {
  if (!canAppend()) return;
  const run = state.currentRun;
  const key = target || "package";
  const guide = Recapture.guide(key, LANG);
  startCaptureFlow(state.resultOrigin, {
    runId: run.run_id, revision: run.revision, count: run.images.length,
    key, guide, side: side || guide.side, date: currentEntry().date,
  });
}

function renderRecapture(run) {
  const options = Recapture.targets(run, LANG);
  const select = $("#retake-target");
  const last = run.recaptures?.at(-1);
  const allowed = canAppend();
  $("#btn-retake-sides").classList.toggle("hidden", !allowed);
  $("#btn-add-retake").classList.toggle("hidden", !allowed);
  $("#retake-plan").hidden = !last && !(allowed && options.length);
  $("#retake-controls").hidden = !allowed || !options.length;
  const update = [];
  if (last) {
    update.push(t("Photos added") + " · " + last.image_ids.length);
    const before = last.previous_assessment.fields[last.target];
    const after = run.compliance.fields[last.target];
    if (before && after) {
      update.push(Recapture.guide(last.target, LANG).title + " · " +
        t("Previous") + " " + (before.value ?? "—") + " · " + t("Now") + " " + (after.value ?? "—"));
    }
    if (last.warnings.length) update.push(...last.warnings.map(t));
    if (run.images.length >= Recapture.limit) update.push(t("Photo limit reached"));
  }
  $("#retake-update").textContent = update.join("\n");
  select.replaceChildren(...options.map(o => new Option(o.title, o.key)));
  select.onchange = () => {
    const selected = options[select.selectedIndex];
    $("#retake-reason").textContent = selected?.reason || "";
    $("#retake-tip").textContent = selected?.hint || "";
  };
  select.onchange();
}

/* ============================================================
   Screen / navigation management
   ============================================================ */
const TABBAR_SCREENS = new Set(["home", "history", "reports", "profile"]);

let _navStack = [];
let _analyzingBusy = false;

async function navigateToTab(screen) {
  if (screen === "home") await renderHome();
  if (screen === "history") await renderHistory(_historyFilter || "all");
  if (screen === "reports") await renderReports();
  if (screen === "profile") renderProfile();
  if (screen === "followup" && _fuCaseRunId) renderFollowupCase();
  showScreen(screen);
}

function showScreen(name, opts = {}) {
  if (name !== "capture") {
    camera?.close();
    if ($("#preview-ocr").checked) {
      stopPreviews();
      updateCaptureState();
    }
  }
  $$(".screen").forEach((el) => el.classList.remove("active"));
  const el = $("#screen-" + name);
  if (el) el.classList.add("active");
  $("#device").classList.toggle("has-tabs", TABBAR_SCREENS.has(name));
  const tabbar = $("#tabbar");
  if (TABBAR_SCREENS.has(name)) {
    tabbar.classList.remove("hidden");
    $$(".tab-item", tabbar).forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.nav === name);
      if (btn.dataset.nav === name) btn.setAttribute("aria-current", "page");
      else btn.removeAttribute("aria-current");
    });
  } else {
    tabbar.classList.add("hidden");
  }
  $("#app-body").scrollTop = 0;
  if (el) el.scrollTop = 0;
  if (name === "result") requestAnimationFrame(moveTabSlider);

  if (opts.fromBack) return;
  const top = _navStack[_navStack.length - 1];
  if (top === name) return;
  if (name === "analyzing") return; // transient — never an in-app back target
  if (name === "result" && top === "capture") {
    // capture→analyzing→result reads as one flow: back from the result skips capture
    _navStack[_navStack.length - 1] = "result";
    if (_navStack.length > 1 && _navStack[_navStack.length - 2] === "result") _navStack.splice(_navStack.length - 2, 1);
    try { history.replaceState({ screen: "result" }, "", location.href); } catch (e) { /* ignore */ }
    return;
  }
  _navStack.push(name);
  try { history.pushState({ screen: name }, "", location.href); } catch (e) { /* ignore */ }
}

function goBack() {
  if (_analyzingBusy) { toast(t("Analyzing — please wait for the result")); return; }
  if (_navStack.length > 1) history.back();
  else navigateToTab("home");
}

async function repaintOnBack(name) {
  try {
    if (name === "home") await renderHome();
    if (name === "history") await renderHistory(_historyFilter || "all");
    if (name === "reports") await renderReports();
    if (name === "profile") renderProfile();
    if (name === "followup" && _fuCaseRunId) renderFollowupCase();
  } catch (e) { /* keep current view */ }
}

function wireNavigationHistory() {
  window.addEventListener("popstate", (e) => {
    if (!state.officer) return; // no active session — let the browser leave normally
    if (_analyzingBusy) { history.forward(); return; } // not escapable mid-request
    const s = e.state && e.state.screen;
    const idx = s ? _navStack.lastIndexOf(s) : -1;
    if (idx !== _navStack.length - 1) {
      if (idx >= 0) _navStack.length = idx + 1;
      else if (_navStack.length > 1) _navStack.pop();
    }
    const target = _navStack[_navStack.length - 1] || "home";
    if (_navStack.length <= 1 || !s || s === "analyzing") {
      // back pressed at a root tab (or past our entries, e.g. toward /login) — re-trap the session
      try { history.pushState({ screen: target }, "", location.href); } catch (err) { /* ignore */ }
    }
    showScreen(target, { fromBack: true });
    repaintOnBack(target);
  });
}

let toastTimer = null;
function toast(message, position) {
  const el = $("#toast");
  $("#toast-text").textContent = message;
  el.classList.toggle("top", position === "top");
  const bar = el.querySelector(".t-bar i");
  if (bar) { bar.style.animation = "none"; void bar.offsetWidth; bar.style.animation = ""; }
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2400);
}

function confirmSheet(message, opts = {}) {
  const { title = t("Are you sure?"), okLabel = t("Confirm"), cancelLabel = t("Cancel"), danger = false } = opts;
  return new Promise((resolve) => {
    const prev = $("#confirm-sheet");
    if (prev) prev.remove();
    const host = document.createElement("div");
    host.id = "confirm-sheet";
    host.className = "confirm-sheet" + (danger ? " danger" : "");
    host.innerHTML = `
      <div class="cs-back"></div>
      <div class="cs-card">
        <div class="cs-handle"></div>
        <div class="cs-title">${esc(title)}</div>
        <div class="cs-msg">${esc(message)}</div>
        <button class="btn btn-primary cs-ok">${esc(okLabel)}</button>
        <button class="btn btn-ghost cs-cancel">${esc(cancelLabel)}</button>
      </div>`;
    $("#device").appendChild(host);
    requestAnimationFrame(() => host.classList.add("open"));
    const close = (v) => { host.classList.remove("open"); setTimeout(() => host.remove(), 260); resolve(v); };
    host.querySelector(".cs-ok").addEventListener("click", () => close(true));
    host.querySelector(".cs-cancel").addEventListener("click", () => close(false));
    host.querySelector(".cs-back").addEventListener("click", () => close(false));
  });
}

/* ============================================================
    Boot / auth
    ============================================================ */
function migrateStoredHistory() {
  // Legacy global history (pre-MongoDB) is scoped per-officer; clear the shared key to avoid cross-officer leakage.
  try { localStorage.removeItem(STORAGE_KEYS.history); } catch (e) {}
  // Per-officer cache is kept only as offline fallback — server is source of truth.
}

function mapScanDoc(entry) {
  // MongoDB scan doc → officer history entry shape used by renderers
  const fu = entry.follow_up || { status: "NONE", priority: "medium", history: [] };
  return {
    id: entry.inspection_id || entry.run_id,
    runId: entry.run_id,
    date: entry.date,
    product: entry.product || "Unnamed product",
    brand: entry.brand,
    flavour: entry.flavour,
    city: entry.city,
    status: entry.status,
    passed: entry.passed || 0,
    failed: entry.failed || 0,
    review: entry.review || 0,
    submitted: !!entry.submitted,
    reportGenerated: !!entry.report_generated,
    imageCount: entry.image_count || 0,
    parentRunId: entry.parent_run_id || null,
    followUp: fu,
    raw: entry.result ? { ...entry.result, inspection_id: entry.inspection_id } : null,
    _doc: entry,
  };
}

function isFollowupOpen(h) {
  const st = ((h.followUp || {}).status || "NONE").toUpperCase();
  return ["OPEN", "ASSIGNED", "IN_PROGRESS", "OVERDUE", "ESCALATED"].includes(st);
}

function cacheHistory() {
  if (CLOUD_APP) return;
  writeJSON(historyKey(), state.history.map(({ raw, _doc, ...summary }) => summary));
}

async function syncHistoryFromServer() {
  if (!state.officer) return;
  let synced = false;
  try {
    const res = await authFetch("/api/officer/scans?limit=200");
    const data = await res.json();
    if (!res.ok) throw new Error("History unavailable");
    if (!Array.isArray(data.scans)) throw new Error("Invalid history");
    state.history = data.scans.map(mapScanDoc);
    synced = true;
    // Cache per-officer for offline viewer (stripped of heavy boxes, just markers)
    cacheHistory();
    state.settings.lastSync = new Date().toISOString();
    writeJSON(STORAGE_KEYS.settings, state.settings);
  } catch (e) {
    // Offline fallback: load per-officer cache if server unreachable
    const cached = CLOUD_APP ? null : readJSON(historyKey(), null);
    if (Array.isArray(cached) && cached.length) state.history = cached;
  }
  try {
    const fres = await authFetch("/api/officer/followups");
    const fdata = await fres.json();
    if (fres.ok && Array.isArray(fdata.followups)) state.followups = fdata.followups.map(mapScanDoc);
  } catch (e) { /* keep previous */ }
  return synced;
}

const authHeaders = InspectionSession.headers;
let signingOut = false;

async function authFetch(path, opts = {}) {
  const res = await fetch(path, {
    ...opts,
    headers: { ...(opts.headers || {}), ...authHeaders() },
  });
  if (res.status === 401) {
    if (signingOut) throw new Error("Signing out");
    InspectionSession.signIn();
    throw new Error("Signed out — please sign in again.");
  }
  return res;
}

async function boot() {
  const me = await InspectionSession.open("officer");
  if (!me) return;
  migrateStoredHistory();
  wireStaticEvents();
  renderPhotoStrip();
  if (me.role === "admin") {
    $("#admin-desk").hidden = false;
    $("#admin-desk").onclick = () => location.assign("/supervise");
  }
  $("#retry-history").onclick = async event => {
    const retry = event.currentTarget;
    retry.disabled = true;
    try { await renderHome(); } finally { retry.disabled = false; }
  };
  state.officer = { id: me.id, name: me.name, admin: me.role === "admin", dept: me.dept || "Legal Metrology Department" };
  await enterApp();
}

async function enterApp() {
  await syncOfficerPrefs();
  applyLang(false); // translate static chrome before screens paint
  renderProfile();
  await renderHome();
  try { history.replaceState({ screen: "home" }, "", location.href); } catch (e) { /* ignore */ }
  showScreen("home");
  $("#device").inert = false;
  $("#boot-loader").remove();
  tryGeolocate();
  // Keep officer view live: resync when tab regains focus or visibility
  window.addEventListener("focus", async () => {
    if ($("#screen-home").classList.contains("active")) {
      await renderHome();
      _fuSig = fuSig(state.followups);
      return;
    }
    await syncHistoryFromServer();
    _fuSig = fuSig(state.followups);
    const active = document.querySelector(".screen.active");
    if (!active) return;
    if (active.id === "screen-history") await renderHistory(_historyFilter || "all");
    if (active.id === "screen-reports") await renderReports();
    if (active.id === "screen-followup" && _fuCaseRunId && !_fuOutcomeAnimating) renderFollowupCase();
  });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) pollOfficerFollowups();
  });
  // ...and poll for newly assigned follow-ups while the app is open
  _fuSig = fuSig(state.followups);
  setInterval(pollOfficerFollowups, 20000);
}

async function syncOfficerPrefs() {
  try {
    const res = await authFetch("/api/officer/prefs");
    const data = await res.json();
    const prefs = data.prefs || {};
    if (prefs.default_backend) state.settings.defaultBackend = prefs.default_backend;
    if (typeof prefs.assisted_analysis === "boolean") state.settings.assistedAnalysis = prefs.assisted_analysis;
    if (prefs.lang === "en" || prefs.lang === "hi") state.settings.lang = prefs.lang;
    LANG = state.settings.lang === "hi" ? "hi" : "en";
    writeJSON(STORAGE_KEYS.settings, state.settings);
  } catch (e) { /* offline — keep localStorage values */ }
  LANG = state.settings.lang === "hi" ? "hi" : "en";
}

function pushOfficerPrefs() {
  writeJSON(STORAGE_KEYS.settings, state.settings);
  authFetch("/api/officer/prefs", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      default_backend: state.settings.defaultBackend,
      assisted_analysis: isAssisted(),
      lang: LANG,
    }),
  }).catch(() => { /* retried on next change / login */ });
}

async function logout() {
  if (signingOut) return;
  signingOut = true;
  try { await authFetch("/api/auth/logout", { method: "POST" }); } catch (e) { /* ignore */ }
  InspectionSession.signIn();
}

function tryGeolocate() {
  if (CLOUD_APP) return;
  const fallback = { lat: 28.6139, lng: 77.2090 };
  function apply(pos) {
    const loc = { lat: pos.coords.latitude, lng: pos.coords.longitude };
    // Guard against cached stale fixes and absurd accuracy claims.
    if (!isFinite(loc.lat) || !isFinite(loc.lng)) return;
    state.location = loc;
    updateLocationUI();
    reverseGeocodeCity(loc.lat, loc.lng).then((city) => {
      if (city) { state.city = city; updateLocationUI(); }
    }).catch(() => {});
  }
  function onError() {
    if (!state.location) {
      state.locationError = true;
      updateLocationUI();
    }
  }
  if (!navigator.geolocation) { onError(); return; }
  navigator.geolocation.watchPosition(apply, onError, { enableHighAccuracy: true, maximumAge: 30000, timeout: 8000 });
  navigator.geolocation.getCurrentPosition(apply, onError, { enableHighAccuracy: false, maximumAge: 60000, timeout: 8000 });
}

function updateLocationUI() {
  const badge = $("#loc-badge");
  if (!badge) return;
  if (CLOUD_APP) {
    badge.textContent = t("GPS off");
    return;
  }
  if (state.location) {
    const city = state.city ? `${state.city} · ` : "";
    badge.className = "loc-badge ok";
    badge.textContent = `GPS ${city}${state.location.lat.toFixed(4)}, ${state.location.lng.toFixed(4)}`;
  } else if (state.locationError) {
    badge.className = "loc-badge warn";
    badge.textContent = t("GPS unavailable — allow location for heatmap");
  } else {
    badge.className = "loc-badge";
    badge.textContent = t("Acquiring GPS...");
  }
}

async function reverseGeocodeCity(lat, lng) {
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&zoom=10&addressdetails=1`;
    const res = await fetch(url, { headers: { Accept: "application/json" } });
    if (!res.ok) return null;
    const data = await res.json();
    const addr = data.address || {};
    return addr.city || addr.town || addr.village || addr.county || addr.state_district || null;
  } catch (e) { return null; }
}

/* ============================================================
   Static event wiring (elements that always exist)
   ============================================================ */
function wireStaticEvents() {
  // Auth is handled by the landing page (/); this app boots from its session.
  wireNavigationHistory();

  // Tab bar
  $$(".tab-item[data-nav]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const screen = btn.dataset.nav;
      if (screen === "home") await renderHome();
      if (screen === "history") await renderHistory(_historyFilter || "all");
      if (screen === "reports") await renderReports();
      if (screen === "profile") renderProfile();
      showScreen(screen);
    });
  });
  $("#tab-scan").addEventListener("click", () => startCaptureFlow("home"));
  $("#home-scan-cta").addEventListener("click", () => startCaptureFlow("home"));
  $("#desk-profile").addEventListener("click", () => $('.tab-item[data-nav="profile"]').click());
  $("#activity-period").addEventListener("change", () => {
    renderActivity();
    renderRecent();
  });
  $$("[data-activity]").forEach(button => button.addEventListener("click", () => {
    const tab = $(`#recent-filters [data-recent="${button.dataset.activity}"]`);
    tab.click();
    tab.focus({ preventScroll: true });
    $("#home-recent-card").scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
  }));
  $$("#recent-filters button").forEach(button => button.addEventListener("click", () => {
    $$("#recent-filters button").forEach(b => b.setAttribute("aria-pressed", String(b === button)));
    renderRecent();
  }));
  $("#desk-view-all").addEventListener("click", () => $("#qa-history").click());
  $("#qa-history").addEventListener("click", async () => { await renderHistory("all"); showScreen("history"); });
  const guide = $("#capture-guide");
  $("#qa-guide").addEventListener("click", () => {
    guide.returnValue = "";
    guide.showModal();
  });
  guide.addEventListener("close", () => {
    if (guide.returnValue === "scan") startCaptureFlow("home");
  });
  $("#qa-reports").addEventListener("click", async () => { await renderReports(); showScreen("reports"); });

  // Capture
  $("#capture-back").addEventListener("click", () => goBack());
  $("#analysis-options").addEventListener("change", renderOptionCount);
  if (CLOUD_APP) {
    $("#detector-ocr").disabled = true;
    $("#detector-ocr").closest("label").hidden = true;
  }
  for (const button of $$("#shot-guide button")) {
    button.addEventListener("click", () => {
      selectedView = selectedView === button.dataset.side ? "" : button.dataset.side;
      updateCaptureState();
    });
  }
  $("#btn-upload-photos").addEventListener("click", () => $("#bulk-input").click());
  const live = $("#live-camera");
  camera = CaptureGuide.bind(live, t, (file, view, count, active) => addPhotoFiles([file], view, count, active), () => {
    $("#camera-fallback").hidden = false;
    $("#native-camera").focus();
  });
  live.addEventListener("close", () => {
    if (!$("#screen-capture").classList.contains("active") || live.open) return;
    updateCaptureState();
    if ($("#btn-live-capture").disabled && !$("#btn-proceed-analysis").disabled) {
      $("#btn-proceed-analysis").focus({ preventScroll: true });
    }
  });
  $("#native-camera").addEventListener("click", () => $("#camera-input").click());
  $("#btn-live-capture").addEventListener("click", () => {
    $("#camera-fallback").hidden = true;
    const side = $("#camera-side");
    fillViews(side);
    side.querySelector('[value="bottom"]').textContent = t("Bottom") + " · " + t("Date stamp");
    camera.open(nextView(), {
      views: state.photos.map(shot => shot.view),
      remaining: photoLimit() - state.photos.length,
      targeted: !!recapture && recapture.key !== "package",
    });
  });
  $("#bulk-input").addEventListener("change", async (e) => {
    await addPhotoFiles(e.target.files, e.target.files.length === 1 ? selectedView : "");
    e.target.value = "";
  });
  $("#camera-input").addEventListener("change", async (e) => {
    await addPhotoFiles(e.target.files, selectedView || nextView());
    e.target.value = "";
  });
  $("#btn-proceed-analysis").addEventListener("click", onProceedToAnalysis);
  $("#preview-ocr").addEventListener("change", () => {
    if (!$("#preview-ocr").checked) stopPreviews();
    updateCaptureState();
  });
  $("#preview-retry").addEventListener("click", () => {
    for (const shot of state.photos) if (shot.preview?.failed) delete shot.preview;
    $("#preview-ocr").focus();
    updateCaptureState();
  });
  $("#import-label").addEventListener("change", () => {
    renderPhotoStrip();
    updateCaptureState();
  });

  // Per-screen refresh (in-place, no navigation)
  ["#history-refresh", "#reports-refresh", "#profile-refresh", "#followup-refresh"].forEach((sel) => {
    const btn = $(sel);
    if (!btn) return;
    btn.innerHTML = ICONS.refresh;
    btn.addEventListener("click", () => refreshCurrentScreen(btn));
  });

  // Result
  $("#result-back").addEventListener("click", () => goBack());
  $("#followup-back").addEventListener("click", () => {
    _fuCaseRunId = null;
    goBack();
  });
  $$(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => activateResultTab(btn.dataset.tab));
  });
  window.addEventListener("resize", () => {
    if ($("#screen-result").classList.contains("active")) moveTabSlider();
  });
  $("#btn-review-findings").addEventListener("click", () => {
    activateResultTab("details");
    $("#screen-result").scrollTop = 0;
  });
  $("#btn-generate-report").addEventListener("click", () => {
    markCurrentReportGenerated();
    renderReport();
    showScreen("report");
  });
  $("#review-title").addEventListener("click", () => inspectReading("product_name"));
  $("#btn-retake-sides").addEventListener("click", () => retakeFlow());
  $("#retake-start").addEventListener("click", () => retakeFlow(null, $("#retake-target").value));
  $("#btn-add-retake").addEventListener("click", () => retakeFlow());
  $("#sum-view-more").addEventListener("click", () => {
    const extra = $("#sum-prod-extra");
    const btn = $("#sum-view-more");
    const open = extra.classList.toggle("open");
    btn.classList.toggle("open", open);
    btn.firstChild.textContent = open ? `${t("View less")} ` : `${t("View more")} `;
  });
  const evSelWrap = $("#ev-select-wrap");
  if (evSelWrap) {
    evSelWrap.addEventListener("click", (e) => {
      const opt = e.target.closest(".cdrop-opt");
      if (opt) {
        state.evidenceIdx = Number(opt.dataset.val) || 0;
        evSelWrap.classList.remove("open");
        renderEvidence(state.currentRun ? state.currentRun.images || [] : []);
        return;
      }
      const btn = e.target.closest("#ev-select-btn");
      if (btn) {
        evSelWrap.classList.toggle("open");
        closeOtherEvDrops(evSelWrap);
      }
    });
    if (!window.__evDropCloser) {
      window.__evDropCloser = true;
      document.addEventListener("click", (e) => {
        const el = $("#ev-select-wrap");
        if (el && el.classList.contains("open") && !el.contains(e.target)) el.classList.remove("open");
      });
    }
  }
  $("#ev-prev").addEventListener("click", () => stepEvidence(-1));
  $("#ev-next").addEventListener("click", () => stepEvidence(1));
  $$(".ev-mode-btn").forEach((btn) => btn.addEventListener("click", () => {
    state.evidenceMode = btn.dataset.evidenceMode;
    renderEvidence(state.currentRun ? state.currentRun.images || [] : []);
  }));
  $("#ev-show-ocr").addEventListener("change", (e) => {
    state.showOcrBoxes = e.target.checked;
    renderEvidence(state.currentRun ? state.currentRun.images || [] : []);
  });

  // Report
  $("#report-back").addEventListener("click", () => goBack());
  $("#report-share").addEventListener("click", downloadPdf);
  $("#btn-download-pdf").addEventListener("click", downloadPdf);
  $("#btn-submit-supervisor").addEventListener("click", submitToSupervisor);
  $("#result-submit-report").addEventListener("click", submitToSupervisor);

  // History
  $$("#history-filters .filter-chip").forEach((chip) => {
    chip.addEventListener("click", async () => {
      $$("#history-filters .filter-chip").forEach((c) => c.classList.remove("active"));
      chip.classList.add("active");
      await renderHistory(chip.dataset.filter);
    });
  });

  // Revisit tracker filters
  $$("#revisit-filters .filter-chip").forEach((chip) => {
    chip.addEventListener("click", async () => {
      $$("#revisit-filters .filter-chip").forEach((c) => c.classList.remove("active"));
      chip.classList.add("active");
      await renderReports(chip.dataset.filter);
    });
  });
  $("#history-clear").addEventListener("click", async () => {
    if (!state.history.length) return;
    const ok = await confirmSheet(t("Server records remain for your supervisor. This only clears the list on this device."), { title: t("Clear history?"), okLabel: t("Clear"), danger: true });
    if (ok) {
      try { localStorage.removeItem(historyKey()); } catch (e) {}
      state.history = [];
      await renderHistory();
      await renderHome();
      toast(t("History cleared on this device"));
    }
  });

  // Profile
  $("#profile-sync").addEventListener("click", async () => {
    await syncHistoryFromServer();
    renderProfile();
    await renderHome();
    toast(t("Data synced from server"));
  });
  $("#profile-settings").addEventListener("click", () => {
    const order = ["paddle"];
    const next = order[(order.indexOf(state.settings.defaultBackend) + 1) % order.length];
    state.settings.defaultBackend = next;
    pushOfficerPrefs();
    paintSettingsRow();
    toast(`${t("Default OCR engine set to")} ${next}`);
  });
  $("#profile-assisted").addEventListener("click", () => {
    state.settings.assistedAnalysis = !(state.settings.assistedAnalysis !== false);
    pushOfficerPrefs();
    paintAssistedSwitch();
    toast(state.settings.assistedAnalysis ? t("Assisted Analysis on") : t("Assisted Analysis off"));
  });
  $("#profile-lang").addEventListener("click", () => {
    LANG = LANG === "en" ? "hi" : "en";
    state.settings.lang = LANG;
    pushOfficerPrefs();
    paintLangSwitch();
    applyLang();
    toast(LANG === "hi" ? t("Language set to Hindi") : t("Language set to English"));
  });
  $("#profile-help").addEventListener("click", () => {
    toast(t("For support, contact your district Legal Metrology office."));
  });
  $("#profile-logout").addEventListener("click", async () => {
    if (await confirmSheet(t("You will need to sign in again to continue."), { title: t("Log out?"), okLabel: t("Log out"), danger: true })) logout();
  });
}

/* ============================================================
    HOME
    ============================================================ */
let activityOverview = null;
let historySynced = false;

function activityEntries() {
  if ($("#activity-period").value !== "month") return state.history;
  const now = new Date();
  return state.history.filter(({ date }) => {
    const d = new Date(date);
    return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
  });
}

function renderActivity() {
  const monthly = $("#activity-period").value === "month";
  const entries = activityEntries();
  const totals = !monthly && Number.isInteger(activityOverview?.total_scans) ? activityOverview : null;
  const available = historySynced || state.history.length > 0;
  const counts = [
    totals?.total_scans ?? (available ? entries.length : "—"),
    totals?.violations ?? (available ? entries.filter(h => h.status === "NON-COMPLIANT").length : "—"),
    totals?.pending ?? (available ? entries.filter(h => !h.submitted).length : "—"),
  ];
  ["scans", "flagged", "pending"].forEach((key, i) => {
    $("#stat-" + key).textContent = counts[i];
  });
  $$("[data-activity]").forEach(button => { button.disabled = !state.history.length; });
  const note = $("#activity-note");
  const capped = entries.length === 200 && activityOverview?.total_scans !== 200;
  note.textContent = totals ? "" : !historySynced ? t("Showing available history only.")
    : capped ? t("Based on the latest 200 scans.") : "";
  note.hidden = !note.textContent;
}

async function renderHome() {
  if (!state.officer) return;
  const { name, id } = state.officer;
  $("#desk-name").textContent = name;
  $("#desk-id").textContent = state.officer.admin ? "Full access" : id;
  const initials = name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase();
  $$(".desk-avatar").forEach(el => { el.textContent = initials; });
  const today = new Date();
  $("#desk-date").textContent = today.toLocaleDateString(LANG === "hi" ? "hi-IN" : "en-IN", {
    weekday: "short", day: "numeric", month: "short", year: "numeric",
  });

  $("#home-recent-card").setAttribute("aria-busy", "true");
  const overview = authFetch("/api/officer/overview")
    .then(res => res.ok ? res.json() : null).catch(() => null);
  [historySynced, activityOverview] = await Promise.all([syncHistoryFromServer(), overview]);
  renderActivity();
  renderFollowupBanner();
  renderRecent();
  $("#home-recent-card").setAttribute("aria-busy", "false");
}

function renderRecent() {
  const filter = $("#recent-filters [aria-pressed=true]").dataset.recent;
  const recent = activityEntries().filter(entry => {
    if (filter === "flagged") return entry.status === "NON-COMPLIANT";
    if (filter === "pending") return !entry.submitted;
    return true;
  }).sort((a, b) => new Date(b.date) - new Date(a.date)).slice(0, 5);
  $("#recent-filters").hidden = !state.history.length;
  $("#home-recent-list").replaceChildren(...recent.map(buildRecentRow));
  $("#home-recent-empty").classList.toggle("hidden", recent.length > 0);
  if (recent.length) return;

  const failed = !state.history.length && (!historySynced || activityOverview?.total_scans > 0);
  $("#retry-history").hidden = !failed;
  $("#retry-history").textContent = LANG === "hi" ? "फिर कोशिश करें" : "Try again";
  let heading = "No inspections yet";
  let detail = "Your recent scans will appear here.";
  if (failed) {
    heading = "Unable to load inspections";
    detail = "Check your connection and try again.";
  } else if (state.history.length) {
    heading = filter === "pending" ? "No pending inspections"
      : filter === "flagged" ? "No flagged inspections" : "No inspections this month";
    detail = !historySynced ? "Showing available history only."
      : state.history.length >= 200 ? "Checked the latest 200 inspections."
      : $("#activity-period").value === "month" ? "Showing this month only." : "";
  }
  $("#home-recent-empty strong").textContent = t(heading);
  $("#home-recent-empty span").textContent = detail ? t(detail) : "";
}

function buildRecentRow(h) {
  const row = document.createElement("button");
  row.type = "button";
  row.className = "recent-row";
  row.innerHTML = `
    <div class="recent-thumb">${ICONS.image}</div>
    <div class="recent-info">
      <div class="rn">${esc(h.product || t("Unnamed product"))}</div>
      <div class="rd">${esc(fmtDate(h.date))}</div>
    </div>
    <span class="status-chip ${esc(h.status)}"><span class="status-dot"></span>${esc(statusLabel(h.status))}</span>
  `;
  row.addEventListener("click", () => openHistoryEntry(h.id, "home"));
  return row;
}

function statusLabel(status) {
  if (status === "COMPLIANT") return t("Compliant");
  if (status === "NON-COMPLIANT") return t("Flagged");
  if (status === "REVIEW") return t("Review");
  return status;
}

function fuStageOf(fu) {
  // Mirrors the server's case_stage() so legacy docs (status without stage) read correctly.
  let st = String((fu || {}).stage || "").toLowerCase();
  const s = String((fu || {}).status || "NONE").toUpperCase();
  const open = ["OPEN", "ASSIGNED", "IN_PROGRESS", "OVERDUE", "ESCALATED"].includes(s);
  if (st === "resolved" && open) st = "notice";
  if (st && st !== "none") return st;
  if (s === "NONE") return "none";
  if (s === "RESOLVED") return "resolved";
  if (s === "ESCALATED") return "legal";
  if (s === "IN_PROGRESS") return "verification";
  return "notice";
}

function fuStageLabel(fu) {
  const st = fuStageOf(fu);
  if (st === "none") return t("Not started");
  if (st === "notice") return t("Notice sent");
  if (st === "verification") return t("Under supervisor review");
  if (st === "challan") return t("Challan issued");
  if (st === "legal") return t("Legal escalation");
  if (st === "resolved") return t("Resolved");
  return null;
}

function fuSla(fu) {
  const due = fu && fu.due_date ? new Date(fu.due_date).getTime() : NaN;
  if (!isFinite(due)) return null;
  const ms = due - Date.now();
  const abs = Math.abs(ms);
  const d = Math.floor(abs / 86400000);
  const h = Math.floor((abs % 86400000) / 3600000);
  const text = d >= 1 ? `${d}d` : h >= 1 ? `${h}h` : `${Math.max(1, Math.floor(abs / 60000))}m`;
  return {
    overdue: ms < 0,
    label: ms < 0 ? `${text} ${t("overdue")}` : `${text} ${t("left")}`,
    cls: ms < 0 ? "over" : d < 2 ? "soon" : "ok",
  };
}

function fuMetaBits(h) {
  const fu = h.followUp || {};
  const sla = fuSla(fu);
  const stage = fuStageOf(fu);
  const prio = String(fu.priority || "medium").toLowerCase();
  return `
    <div class="fu-badges">
      <span class="stage-chip stage-${esc(stage)}">${esc(fuStageLabel(fu) || t("Open"))}</span>
      ${sla ? `<span class="sla-chip ${sla.cls}">${ICONS.clock}${esc(sla.label)}</span>` : ""}
      <span class="prio-chip prio-${esc(prio)}">${esc(prio)} ${esc(t("priority"))}</span>
    </div>`;
}

function fuTimelineEvents(fu) {
  const evs = [...(fu.history || [])];
  const seen = new Set(evs.map((e) => `${e.at}|${e.action}|${e.note}`));
  (fu.notes || []).forEach((n) => {
    const key = `${n.at}|note|${n.text}`;
    if (seen.has(key)) return;
    evs.push({ at: n.at, by: n.by, by_name: n.by_name, action: "note", note: n.text });
  });
  return evs.sort((a, b) => new Date(a.at || 0) - new Date(b.at || 0));
}

const FU_ACTION_LABELS = {
  open: "Follow-up opened",
  assign: "Officer assigned",
  accept: "Accepted by officer",
  note: "Note added",
  resolve: "Marked resolved",
  reopen: "Case reopened",
  escalate: "Escalated",
  initiate: "Case initiated — notice sent",
  generate_notice: "Notice sent to enterprise",
  record_outcome: "Re-inspection outcome recorded",
  generate_challan: "Challan issued",
  mark_challan_paid: "Challan paid",
  escalate_legal: "Escalated to legal",
  resolve_case: "Case resolved",
  reopen_case: "Case reopened",
  revisit: "Re-visit captured",
};

function fuDueMs(fu) {
  const due = (fu || {}).due_date ? new Date(fu.due_date).getTime() : NaN;
  return isFinite(due) ? due : 8.64e15;
}

function followFuCases() {
  return (state.followups || []).filter(isFollowupOpen)
    .sort((a, b) => fuDueMs(a.followUp) - fuDueMs(b.followUp));
}

function findFuCase(runId) {
  return (state.followups || []).find((x) => x.runId === runId)
    || state.history.find((x) => x.runId === runId)
    || null;
}

let _fuSig = "";
let _historyFilter = "all";
let _revisitFilter = "all";
function fuSig(list) {
  return (list || []).map((x) => {
    const fu = x.followUp || {};
    return `${x.runId}:${String(fu.stage || "")}:${String(fu.status || "")}:${fu.awaiting_challan ? "A" : ""}:${fu.resolved_at || ""}`;
  }).sort().join("|");
}

async function refreshFollowupUI() {
  renderFollowupBanner();
  const active = document.querySelector(".screen.active");
  if (!active) return;
  try {
    if (active.id === "screen-home") await renderHome();
    if (active.id === "screen-history") await renderHistory(_historyFilter || "all");
    if (active.id === "screen-reports") await renderReports();
    if (active.id === "screen-followup" && _fuCaseRunId && !_fuOutcomeAnimating) renderFollowupCase();
  } catch (e) { /* keep current view */ }
}

async function refreshCurrentScreen(btn) {
  const active = document.querySelector(".screen.active");
  if (!active || !btn || btn.classList.contains("spinning")) return;
  btn.classList.add("spinning");
  try {
    await syncHistoryFromServer();
    _fuSig = fuSig(state.followups);
    if (active.id === "screen-home") await renderHome();
    if (active.id === "screen-history") await renderHistory(_historyFilter || "all");
    if (active.id === "screen-reports") await renderReports();
    if (active.id === "screen-profile") renderProfile();
    if (active.id === "screen-followup" && _fuCaseRunId && !_fuOutcomeAnimating) renderFollowupCase();
    toast(t("Refreshed"));
  } finally {
    setTimeout(() => btn.classList.remove("spinning"), 350);
  }
}

async function pollOfficerFollowups() {
  // Real-time follow-up updates: lightweight 20s poll, never interrupts photo flow.
  try {
    if (document.hidden || !state.officer) return;
    const active = document.querySelector(".screen.active");
    if (active && ["screen-capture", "screen-analyzing", "screen-result"].includes(active.id)) return;
    const fres = await authFetch("/api/officer/followups");
    const fdata = await fres.json();
    const list = Array.isArray(fdata.followups) ? fdata.followups.map(mapScanDoc) : [];
    const sig = fuSig(list);
    if (!_fuSig) { _fuSig = sig; return; }
    if (sig === _fuSig) return;
    const known = new Map((state.followups || []).map((x) => [x.runId, fuSig([x])]));
    const fresh = list.filter((x) => !known.has(x.runId));
    const moved = list.filter((x) => known.has(x.runId) && known.get(x.runId) !== fuSig([x]));
    const wasViewed = _fuCaseRunId && known.has(_fuCaseRunId) && !list.some((x) => x.runId === _fuCaseRunId);
    state.followups = list;
    _fuSig = sig;
    await refreshFollowupUI();
    fresh.forEach((f) => toast(t("New follow-up assigned: {p}").replace("{p}", f.product || t("case"))));
    moved.forEach((m) => toast(`${m.product || t("Case")}: ${fuStageLabel(m.followUp || m.follow_up || {}) || t("Updated")}`));
    if (wasViewed) {
      // The case the officer was viewing dropped out of the open queue — most likely supervisor resolved it.
      await syncHistoryFromServer();
      await refreshFollowupUI();
      toast(t("Case resolved by supervisor"));
    }
  } catch (e) { /* best-effort; focus-resync is the backstop */ }
}

function renderFollowupBanner() {
  const banner = $("#home-followup-card");
  const open = followFuCases();
  if (!open.length) {
    banner.innerHTML = "";
    banner.style.display = "none";
    return;
  }
  banner.style.display = "";
  banner.innerHTML = `
    <div class="section-title fu-banner-title">${esc(t("Follow-ups assigned ({n})").replace("{n}", String(open.length)))}</div>
    ${open.slice(0, 3).map((h) => {
      return `<button type="button" class="hist-item fu-item" data-fu-row="${esc(h.runId)}">
        <div class="hist-thumb">${ICONS.warn}</div>
        <div class="hist-info">
          <div class="hn">${esc(h.product || t("Unnamed product"))}</div>
          <div class="hd">${[h.brand, h.flavour, h.city].filter(Boolean).map((v) => esc(v)).join(" · ") || esc(fmtDate(h.date))}</div>
          ${fuMetaBits(h)}
        </div>
        <div class="hist-right">${ICONS.arrowRight}</div>
      </button>`;
    }).join("")}
    ${open.length > 3 ? `<button class="fu-more" id="fu-banner-more">${esc(t("View all {n} follow-ups in History").replace("{n}", String(open.length)))}</button>` : ""}`;
  const more = $("#fu-banner-more");
  if (more) {
    more.innerHTML += ` ${ICONS.arrowRight}`;
    more.addEventListener("click", async () => {
      await renderHistory("FOLLOWUP");
      showScreen("history");
    });
  }
  banner.querySelectorAll("[data-fu-row]").forEach((row) => row.addEventListener("click", () => {
    openFollowupCase(row.dataset.fuRow, "home");
  }));
}

function startRevisit(runId, origin) {
  startCaptureFlow(origin || "home", null, runId);
  $("#capture-hint").textContent = t("Re-visit: capture fresh photos of the same product for follow-up closure.");
  toast(t("Re-visit started — photos will link to the original case"));
}

async function fuCaseAction(runId, body, okMsg) {
  try {
    const res = await authFetch(`/api/inspection/${runId}/followup`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { toast((data && data.detail) || t("Action failed")); return false; }
    const local = findFuCase(runId);
    if (local && data.follow_up) local.followUp = data.follow_up;
    await syncHistoryFromServer();
    _fuSig = fuSig(state.followups);
    await refreshFollowupUI();
    if (okMsg) toast(okMsg);
    return true;
  } catch (e) {
    toast(t("Could not reach the server"));
    return false;
  }
}

async function recordFollowupOutcome(runId, result) {
  const ok = await fuCaseAction(runId, { action: "record_outcome", result }, "");
  if (ok) {
    const h = findFuCase(runId);
    const label = result === "compliant" ? t("now compliant") : t("still non-compliant");
    toast(`${t("Outcome")}: ${label} · ${fuStageLabel((h && h.followUp) || {}) || t("Updated")}`);
  }
  return ok;
}

async function addFollowupNote(runId, text) {
  return fuCaseAction(runId, { action: "add_note", note: text }, t("Note added"));
}

/* ============================================================
   FOLLOW-UP CASE DETAIL
   ============================================================ */
let _fuCaseRunId = null;
let _fuCaseReturnTo = "home";
let _fuNoteSubmitted = false;
let _fuOutcomeAnimating = false;
// Findings may only be corrected in the live scanning workflow, not when a
// history entry is reopened — editing a historical case would corrupt the
// pipeline the supervisor already reviewed.
let _findingsEditable = false;

function officerActed(fu) {
  const me = state.officer ? String(state.officer.id) : null;
  const evs = (fu && fu.history) || [];
  if (me && evs.some((e) => e.action === "record_outcome" && String(e.by || "") === me)) return true;
  if (String((fu || {}).status || "NONE").toUpperCase() === "RESOLVED") return true;
  const stage = fuStageOf(fu);
  // From verification on, the supervisor owns the case — officer actions collapse.
  if (stage === "verification") return true;
  // A re-visit child already linked for this case at verification stage = nothing left to start.
  if (stage === "verification" && evs.some((e) => e.action === "revisit" || String(e.note || "").startsWith("Re-visit started"))) return true;
  return stage === "challan" || stage === "legal";
}

async function openFollowupCase(runId, origin) {
  const h = findFuCase(runId);
  if (!h) { toast(t("Case not found")); return; }
  _fuOutcomeAnimating = false;
  _fuCaseRunId = runId;
  _fuCaseReturnTo = origin || "home";
  await syncHistoryFromServer();
  renderFollowupCase();
  showScreen("followup");
}

function renderFollowupCase() {
  const body = $("#followup-body");
  if (!body) return;
  const noteEl = $("#fu-note-text");
  const draft = noteEl && !_fuNoteSubmitted ? noteEl.value : "";
  _fuNoteSubmitted = false;
  const h = findFuCase(_fuCaseRunId);
  if (!h) {
    body.innerHTML = `<div class="empty-note">${esc(t("This case is no longer in your follow-up queue."))}</div>`;
    return;
  }
  const fu = h.followUp || {};
  const stage = fuStageOf(fu);
  const sla = fuSla(fu);
  const prio = String(fu.priority || "medium").toLowerCase();
  const open = isFollowupOpen(h);
  const ownScan = state.history.some((x) => x.runId === h.runId);
  const events = fuTimelineEvents(fu);
  const outcomeEnabled = stage === "notice" || stage === "verification";
  const acted = officerActed(fu);
  const meId = state.officer ? String(state.officer.id) : null;
  const recordedByMe = !!(meId && (fu.history || []).some((e) => e.action === "record_outcome" && String(e.by || "") === meId));
  // Gate on acted up-front so a poll/refresh re-render never flashes the buttons;
  // during the collapse animation the wrap must stay mounted. The action box with
  // re-mark options is only for OPEN follow-ups — compliant/resolved cases never show it.
  const showActions = _fuOutcomeAnimating || (open && !acted);
  const actedMsg = stage === "resolved" ? `${t("Case resolved")} \u2713`
    : stage === "challan" ? t("Challan issued")
    : stage === "legal" ? t("Escalated to legal")
    : recordedByMe ? t("Outcome recorded — awaiting supervisor review")
    : t("Awaiting supervisor review");

  body.innerHTML = `
    <div class="card fu-case-head">
      <div class="fu-case-title">
        <div class="hist-thumb">${ICONS.warn}</div>
        <div class="fu-case-names">
          <div class="hn">${esc(h.product || t("Unnamed product"))}</div>
          <div class="hd">${[h.brand, h.flavour, h.city, fmtDate(h.date)].filter(Boolean).map((v) => esc(v)).join(" · ")}</div>
        </div>
      </div>
      ${fuMetaBits(h)}
      <div class="kv-row"><span class="k">${esc(t("Inspection"))}</span><span class="v">${esc(h.id)}</span></div>
      <div class="kv-row"><span class="k">${esc(t("Scan status"))}</span><span class="v"><span class="status-chip ${esc(h.status)}"><span class="status-dot"></span>${esc(statusLabel(h.status))}</span></span></div>
      <div class="kv-row"><span class="k">${esc(t("Priority"))}</span><span class="v">${esc(prio)}</span></div>
      <div class="kv-row"><span class="k">SLA</span><span class="v">${fu.due_date ? `${esc(fmtDate(fu.due_date))}${sla ? ` — <b class="sla-text ${sla.cls}">${esc(sla.label)}</b>` : ""}` : esc(t("Not set"))}</span></div>
    </div>

    <div class="section-title">${esc(t("Case progress"))}</div>
    <div class="fu-stage-track">
      ${[
        { s: "notice", label: t("Notice + re-visit") },
        { s: "verification", label: t("Supervisor review") },
        { s: "challan", label: t("Challan / legal") },
        { s: "resolved", label: t("Closed") },
      ].map((node, i) => {
        const order = { none: -1, notice: 0, verification: 1, challan: 2, legal: 2, resolved: 3 };
        const cur = order[stage];
        const cls = cur > i ? "done" : cur === i ? "current" : "";
        return `<div class="fu-stage-node ${cls}"><span class="fsn-dot">${cls === "done" ? ICONS.check : ""}</span><span>${esc(node.label)}</span></div>`;
      }).join("")}
    </div>
    ${fu.awaiting_challan ? `<div class="coverage-note warn">${ICONS.flag}<span><b>Challan ready.</b> The re-inspection found the product still non-compliant — your supervisor can now raise the challan.</span></div>` : ""}

    ${showActions ? `
    <div id="fu-actions-wrap">
      <div class="section-title">${esc(t("Actions"))}</div>
      <div class="card fu-actions">
        <button class="btn btn-outline" id="fu-case-revisit">${ICONS.camera}<span>${esc(t("Start re-visit"))}</span></button>
        ${ownScan ? `<button class="btn btn-ghost" id="fu-case-report">${ICONS.arrowRight}<span>${esc(t("Open original report"))}</span></button>` : ""}
        ${open && outcomeEnabled && !acted ? `
          <div class="fu-outcome-row">
            <button class="btn btn-primary btn-sm" id="fu-outcome-ok">${ICONS.check}<span>${esc(t("Compliant"))}</span></button>
            <button class="btn btn-danger-outline btn-sm" id="fu-outcome-bad">${ICONS.cross}<span>${esc(t("Still non-compliant"))}</span></button>
          </div>
        ` : ""}
        ${open && !outcomeEnabled && !acted ? `<div class="lr-sub fu-hint-center">${esc(t("Outcome recording is available once your supervisor issues a notice."))}</div>` : ""}
      </div>
    </div>`
    : recordedByMe ? `
    <div id="fu-actions-wrap" class="fu-verdict-sent">
      <div class="section-title">${esc(t("Actions"))}</div>
      <div class="card fu-actions fu-verdict-sent-card">
        <span class="fvs-ic">${ICONS.check}</span>
        <div><b>${esc(t("Verdict sent for review"))}</b><div class="muted small">${esc(t("The supervisor has been notified — your verdict is locked."))}</div></div>
      </div>
    </div>`
    : `
    <div class="card fu-waiting-card">
      <span class="fwc-ic">${ICONS.clock}</span>
      <span>${esc(actedMsg)}</span>
    </div>`}

    <div class="section-title">${esc(t("Add note"))}</div>
    <div class="card fu-note-card">
      <textarea class="verify-input fu-note-input" id="fu-note-text" rows="3" placeholder="${esc(t("e.g. Shopkeeper promised to correct MRP declaration by Friday."))}"></textarea>
      <button class="btn btn-primary btn-sm" id="fu-note-add">${ICONS.note}<span>${esc(t("Add note"))}</span></button>
    </div>

    <div class="section-title">${esc(t("Case timeline"))}</div>
    <div class="card">
      ${events.length ? `<div class="fu-timeline">${events.map((e) => `
        <div class="fu-tl-item">
          <span class="fu-tl-dot">${ICONS.dot}</span>
          <div class="fu-tl-body">
            <div class="fu-tl-act">${esc(t(FU_ACTION_LABELS[e.action] || String(e.action || "update").replace(/_/g, " ")))}</div>
            ${e.note ? `<div class="fu-tl-note">${esc(e.note)}</div>` : ""}
            <div class="fu-tl-meta">${esc(e.by_name || e.by || "system")} · ${esc(fmtDate(e.at))}</div>
          </div>
        </div>`).join("")}</div>` : `<div class="empty-note">${esc(t("No activity on this case yet."))}</div>`}
    </div>
  `;

  const rv = $("#fu-case-revisit");
  if (rv) rv.addEventListener("click", () => startRevisit(h.runId, "followup"));
  const rep = $("#fu-case-report");
  if (rep) rep.addEventListener("click", () => openHistoryEntry(h.id, "followup"));
  const okB = $("#fu-outcome-ok");
  if (okB) okB.addEventListener("click", () => confirmOutcome(h, "compliant", okB));
  const badB = $("#fu-outcome-bad");
  if (badB) badB.addEventListener("click", () => confirmOutcome(h, "non_compliant", badB));
  const noteB = $("#fu-note-add");
  if (noteB) noteB.addEventListener("click", async () => {
    const inp = $("#fu-note-text");
    const text = inp.value.trim();
    if (!text) { toast(t("Type a note first")); return; }
    noteB.disabled = true;
    _fuNoteSubmitted = true;
    const ok = await addFollowupNote(h.runId, text);
    if (!ok) _fuNoteSubmitted = false;
    noteB.disabled = false;
  });
  const noteInp = $("#fu-note-text");
  if (noteInp && draft) noteInp.value = draft;
}

async function confirmOutcome(h, result, btn) {
  const go = await confirmSheet(t("The supervisor will be notified immediately."), {
    title: result === "compliant" ? t("Mark as compliant?") : t("Mark as still non-compliant?"),
    okLabel: t("Mark"), danger: result !== "compliant",
  });
  if (!go) return;
  const other = result === "compliant" ? $("#fu-outcome-bad") : $("#fu-outcome-ok");
  btn.disabled = true;
  if (other) other.disabled = true;
  _fuOutcomeAnimating = true;
  const ok = await recordFollowupOutcome(h.runId, result);
  if (!ok) { _fuOutcomeAnimating = false; btn.disabled = false; if (other) other.disabled = false; return; }
  const wrap = $("#fu-actions-wrap");
  if (wrap) {
    // Replace the verdict buttons with the confirmation — the re-marking option
    // is gone, the official can't change their decision.
    wrap.innerHTML = `
      <div class="section-title">${esc(t("Actions"))}</div>
      <div class="card fu-actions fu-verdict-sent-card">
        <span class="fvs-ic">${ICONS.check}</span>
        <div><b>${esc(t("Verdict sent for review"))}</b><div class="muted small">${esc(t("The supervisor has been notified — your verdict is locked."))}</div></div>
      </div>`;
    requestAnimationFrame(() => wrap.classList.add("fu-swap-in"));
    setTimeout(() => {
      _fuOutcomeAnimating = false;
      if (_fuCaseRunId === h.runId && $("#screen-followup").classList.contains("active")) renderFollowupCase();
    }, 400);
  } else {
    _fuOutcomeAnimating = false;
    if (_fuCaseRunId) renderFollowupCase();
  }
}

/* ============================================================
   CAPTURE
   ============================================================ */
let camera;
let readingPhotos = false;
let selectedView = "";
const previews = OcrPreview.queue((shot, signal) => OcrPreview.read(shot, signal, authFetch), updateCaptureState);

function stopPreviews() {
  previews.sync([]);
  $("#preview-ocr").checked = false;
  for (const shot of state.photos) delete shot.preview;
}

function renderPreviews(enabled) {
  $("#capture-plan-title").textContent = t(enabled ? "OCR preview" : "Estimated coverage");
  $("#estimate-help").hidden = enabled;
  $("#preview-retry").hidden = !enabled || !state.photos.some(shot => shot.preview?.failed);
  $$("#photo-strip .capture-photo").forEach((tile, i) => {
    const output = tile.querySelector(".preview-readings");
    const details = tile.querySelector(".shot-fields");
    const title = t(enabled ? "Check original photo" : "Visible declarations");
    const summary = details.querySelector("summary");
    summary.textContent = title;
    summary.setAttribute("aria-label", title + " · " + t("Image") + " " + (i + 1));
    details.classList.toggle("previewing", enabled);
    const confirm = tile.querySelector(".confirm-title");
    const result = state.photos[i]?.preview;
    confirm.hidden = !enabled || !result?.fields?.product_name?.reliable;
    confirm.querySelector("input").checked = !!result?.titleConfirmed;
    output.replaceChildren();
    if (!enabled) return;
    if (!result || result.failed) {
      output.textContent = t(result ? "Preview unavailable. You can still run full analysis." : "Reading label…");
      return;
    }
    const list = document.createElement("ul");
    for (const [key, reading] of Object.entries(result.fields)) {
      if (!FIELD_LABELS[key]) continue;
      const li = document.createElement("li");
      const label = document.createElement("strong");
      label.textContent = t(FIELD_LABELS[key]);
      li.append(label, " · " + reading.value);
      if (!reading.reliable || (key === "product_name" && !result.titleConfirmed)) li.append(" · " + t("Needs review"));
      list.append(li);
    }
    output.append(list.childElementCount ? list : t("No declarations read. Try a close-up."));
  });
}

function fillViews(select) {
  select.replaceChildren(new Option(t("Unspecified"), ""));
  for (const side of SIDES) select.add(new Option(t(SIDE_LABELS[side]), side));
}

function capturePlan() {
  return CaptureCoverage.plan(state.photos, {
    preview: $("#preview-ocr").checked,
    imported: $("#import-label").checked,
    previous: recapture ? state.currentRun.compliance : null,
    images: recapture ? state.currentRun.images : [],
    target: recapture,
  });
}

function nextView() {
  if (selectedView) return selectedView;
  if (recapture?.side) return recapture.side;
  const key = capturePlan().next;
  return key ? Recapture.guide(key, LANG).side : "";
}

function photoLimit() {
  return Math.min(MAX_PHOTOS, Recapture.limit - (recapture?.count || 0));
}

function renderOptionCount() {
  const count = $$("#analysis-options label:not([hidden]) input:checked:enabled").length;
  $("#options-count").textContent = t("{n} enabled").replace("{n}", count);
}

function startCaptureFlow(origin, addition = null, parentRun = null) {
  stopPreviews();
  recapture = addition;
  selectedView = "";
  state.resultOrigin = origin;
  state.pendingParentRun = parentRun;
  state.photos = [];
  $("#review-remaining").onclick = null;
  $("#scan-notice").hidden = true;
  if (!addition) $("#adaptive-ocr").checked = true;
  if (!addition) $("#region-ocr").checked = true;
  if (!addition) $("#tiled-ocr").checked = false;
  if (!addition) $("#detector-ocr").checked = false;
  if (!addition) $("#preprocess-ocr").checked = true;
  $("#compare-food").checked = false;
  const prior = addition && state.currentRun.compliance;
  const imported = !!(prior && CaptureCoverage.assessed(prior).some(row => row.key === "country_of_origin"));
  $("#import-label").checked = $("#import-label").disabled = imported;
  $("#coverage-breakdown").open = false;
  $("#catalogue-option").hidden = !!addition;
  $("#analysis-options").open = false;
  renderOptionCount();
  $("#capture-error").hidden = true;
  $("#btn-proceed-analysis span").textContent = t(addition ? "Add photos and reassess" : "Proceed to analysis");
  readingPhotos = false;
  $("#camera-fallback").hidden = true;
  renderPhotoStrip();
  updateCaptureState();
  if (addition) {
    $("#capture-hint").textContent = state.currentRun.inspection_id + " · " +
      t("Photos kept") + " " + addition.count + " · " + t("New photos only");
  } else if (!state.pendingParentRun) {
    $("#capture-hint").textContent = CLOUD_APP
      ? t("Choose up to 6 photos of one pack. Larger photos are sent as 2 MP copies in groups of up to two.")
      : t("Add up to 6 photos of the package — front, back and close-ups of small print.");
  }
  showScreen("capture");
  $("#screen-capture .screen-content").scrollTop = 0;
  if (addition) $("#btn-upload-photos").focus({ preventScroll: true });
}

async function addPhotoFiles(fileList, view = "", frameCount = 0, active = () => true) {
  if (readingPhotos) return;
  const photos = state.photos;
  const initialCount = photos.length;
  readingPhotos = true;
  updateCaptureState();
  try {
    for (const source of Array.from(fileList)) {
      let file = source;
      if (photos.length >= photoLimit()) {
        toast(t("Photo limit reached"));
        break;
      }
      if (!file?.type.startsWith("image/")) continue;
      if (file.size > 10 * 1024 * 1024) {
        toast(t("Photo exceeds 10 MB"));
        continue;
      }
      let dataUrl = await fileToDataUrl(file);
      if (CLOUD_APP) {
        file = await CaptureGuide.cloudCopy(source, dataUrl);
        if (file !== source) dataUrl = await fileToDataUrl(file);
        if (file.size > 10 * 1024 * 1024) {
          toast(t("Photo exceeds 10 MB"));
          continue;
        }
      }
      if (photos !== state.photos || !active()) return;
      if (photos.some(shot => shot.dataUrl === dataUrl)) {
        toast(t("Duplicate photo skipped"));
        continue;
      }
      const quality = await CaptureGuide.checkPhoto(dataUrl);
      if (photos !== state.photos || !active()) return;
      const side = view || imageSide({filename: file.name}) || recapture?.side || "";
      photos.push({ file, dataUrl, name: file.name, quality, view: side, frameCount });
    }
  } catch {
    toast(t("Could not read photo"));
  } finally {
    if (photos === state.photos) {
      readingPhotos = false;
      if (photos.length > initialCount) selectedView = "";
      renderPhotoStrip();
      updateCaptureState();
      if (photos.length > initialCount && document.activeElement === document.body) {
        const next = photos.length < photoLimit() ? $("#btn-upload-photos") : $("#btn-proceed-analysis");
        next.focus({ preventScroll: true });
      }
    }
  }
  return photos === state.photos && photos.length > initialCount;
}

function showFrameAdvice() {
  const photos = state.photos;
  const best = CaptureGuide.bestFrame(photos.map(shot => shot.quality));
  const messages = [];
  const viewPicks = CaptureGuide.bestPerView(photos);
  let clearest = -1;
  if (photos.length > 1) {
    if (best.count >= 2) {
      if (photos[best.index].quality.issue !== "ready") {
        messages.push(t("No clear preview. Try another photo."));
      } else if (best.tied) {
        messages.push(t("Top previews are tied. Check the small print."));
      } else {
        messages.push(t("Image {n} looks clearest.").replace("{n}", best.index + 1));
        clearest = best.index;
      }
    }
    if (best.count < photos.length) messages.push(t("Some photos could not be compared."));
    messages.push(t("All selected photos will be sent for analysis."));
  }
  $("#frame-advice").textContent = messages.join(" ");
  $$("#photo-strip .capture-photo").forEach((tile, index) => {
    const label = index === clearest ? t("Clearest preview")
      : viewPicks.has(photos[index]) ? t("Best for this view") : "";
    tile.querySelector(".frame-pick").textContent = label;
    tile.classList.toggle("recommended", !!label);
  });
}

function photoDeclarations(shot, index) {
  const details = document.createElement("details");
  details.className = "shot-fields";
  const summary = document.createElement("summary");
  summary.textContent = t("Visible declarations");
  summary.setAttribute("aria-label", summary.textContent + " · " + t("Image") + " " + (index + 1));
  const preview = document.createElement("img");
  preview.alt = t("Image") + " " + (index + 1);
  preview.src = shot.dataUrl;
  const help = document.createElement("p");
  help.textContent = t("Suggested from the view. Tick only what you can read in this photo.");
  details.append(summary, preview, help);
  for (const key of CaptureCoverage.keys($("#import-label").checked)) {
    const label = document.createElement("label");
    label.className = "coverage-choice";
    const input = document.createElement("input");
    input.type = "checkbox";
    input.value = key;
    input.checked = CaptureCoverage.includes(shot, key, recapture);
    input.addEventListener("change", () => {
      shot.marks = { ...shot.marks, [key]: input.checked };
      updateCaptureState();
    });
    label.append(input, t(FIELD_LABELS[key]));
    details.appendChild(label);
  }
  return details;
}

function renderPhotoStrip() {
  const strip = $("#photo-strip");
  strip.innerHTML = "";
  $("#frame-advice").textContent = "";
  if (!state.photos.length) {
    strip.innerHTML = `<div class="empty-note">${esc(t("No photos yet — upload or capture up to {n}.").replace("{n}", photoLimit()))}</div>`;
    return;
  }
  state.photos.forEach((shot, idx) => {
    const tile = document.createElement("div");
    tile.className = "capture-photo";
    tile.innerHTML = `<div class="frame-thumb"><img alt=""><span></span></div>
      <div><strong class="frame-pick"></strong><select></select><p></p></div>
      <button type="button">${ICONS.cross}</button>`;
    tile.querySelector("img").src = shot.dataUrl;
    tile.querySelector(".frame-thumb span").textContent = t("Image") + " " + (idx + 1);
    const select = tile.querySelector("select");
    fillViews(select);
    select.value = shot.view;
    select.setAttribute("aria-label", t("Package view") + " " + (idx + 1));
    tile.querySelector(".frame-pick").id = "frame-pick-" + idx;
    tile.querySelector("p").id = "frame-note-" + idx;
    select.setAttribute("aria-describedby", `frame-pick-${idx} frame-note-${idx}`);
    select.addEventListener("change", () => {
      shot.view = select.value;
      for (const input of $$(".shot-fields input", tile)) {
        input.checked = CaptureCoverage.includes(shot, input.value, recapture);
      }
      showFrameAdvice();
      updateCaptureState();
    });
    const q = shot.quality;
    const note = q
      ? q.score + "/100 · " + t(q.issue === "ready" ? "Check that the print is readable." : CaptureGuide.prompts[q.issue])
      : t("Preview unavailable");
    tile.querySelector("p").textContent = shot.frameCount > 1
      ? t("Selected from {n} frames").replace("{n}", shot.frameCount) + "\n" + note : note;
    tile.querySelector("button").setAttribute("aria-label", t("Remove photo") + " " + (idx + 1));
    tile.querySelector("button").addEventListener("click", () => {
      state.photos.splice(idx, 1);
      renderPhotoStrip();
      updateCaptureState();
      (strip.querySelectorAll("button")[idx] || strip.querySelector("button") || $("#btn-upload-photos")).focus();
    });
    tile.appendChild(photoDeclarations(shot, idx));
    const readings = document.createElement("div");
    readings.className = "preview-readings";
    tile.append(readings);
    const confirm = document.createElement("label");
    confirm.className = "coverage-choice confirm-title";
    confirm.hidden = true;
    const input = document.createElement("input");
    input.type = "checkbox";
    input.addEventListener("change", () => {
      shot.preview.titleConfirmed = input.checked;
      updateCaptureState();
    });
    confirm.append(input, t("The product name matches the photo"));
    tile.append(confirm);
    strip.appendChild(tile);
  });
  showFrameAdvice();
}

function collectAllShots() {
  return state.photos;
}

function renderCoverageRows(list, rows, analyzed = false) {
  const labels = {
    detected: "Detected", verified: "Officer-checked", review: "Needs review",
    preview: "OCR preview", conflict: "Conflicting readings",
    marked: "Marked", estimated: "Estimated", weak: "Check quality",
    typed: "Officer entry only", pending: "Recheck after OCR", missing: analyzed ? "Not detected" : "Capture needed",
  };
  list.replaceChildren(...rows.map(({ key, status, source }) => {
    const li = document.createElement("li");
    const value = document.createElement("strong");
    value.textContent = t(labels[status]);
    if (analyzed && source >= 0) value.textContent += " · " + t("Image") + " " + (source + 1);
    if (["missing", "weak", "review", "pending", "typed", "conflict"].includes(status)) value.className = "needs-check";
    if (analyzed) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "inspect-reading";
      button.append(t(FIELD_LABELS[key]), value);
      button.addEventListener("click", () => inspectReading(key));
      li.append(button);
    } else li.append(t(FIELD_LABELS[key]), value);
    return li;
  }));
}

function captureHint(plan, atLimit) {
  if (plan.gaps.some(row => row.status === "conflict")) return t("Check both labels. Keep all photos for full analysis.");
  if ($("#preview-ocr").checked && (plan.ready || !state.photos.length ||
      state.photos.some(shot => !shot.preview || shot.preview.failed))) {
    return t("Check these readings against the print. Full analysis checks the originals.");
  }
  if (selectedView && !atLimit) return Recapture.guide(
    {front: "product_name", back: "mrp", bottom: "date"}[selectedView], LANG).hint;
  if (plan.ready) return recapture
    ? t("Proceed to reassess the new photos. Other gaps may remain.")
    : t("Check that the MRP, date and small print are visible before proceeding.");
  if (atLimit) return t("Review the selected photos or proceed with gaps.");
  if (state.photos.length && !plan.hasClear) {
    const issue = state.photos.at(-1).quality?.issue;
    return issue ? t(CaptureGuide.prompts[issue]) : t("Preview unavailable");
  }
  if (plan.unassigned) return t("Tag a view or mark what you can read under Visible declarations.");
  if ($("#preview-ocr").checked && plan.next === "product_name" &&
      state.photos.some(shot => shot.preview?.fields?.product_name?.reliable && shot.quality?.issue === "ready")) {
    return t("Check the product name against the original photo.");
  }
  if (recapture && recapture.key !== "package") return recapture.guide.title + " · " + recapture.guide.hint;
  if (plan.next === "country_of_origin" && !$("#preview-ocr").checked) return t("Include the country of origin and mark it under Visible declarations.");
  if (plan.next === "product_name") return t("Start with the front. Include the product name and quantity.");
  if (plan.next === "mrp" && plan.gaps.some(r => r.key === "manufacturer")) {
    return t("Photograph the back. Include the MRP, manufacturer, address and consumer care details.");
  }
  if (!plan.next) return Recapture.guide("package", LANG).hint;
  const guide = Recapture.guide(plan.next, LANG);
  return guide.title + " · " + guide.hint;
}

function captureStatus(plan) {
  if (!state.photos.length) return t("0 images captured");
  if ($("#preview-ocr").checked) {
    if (state.photos.some(shot => !shot.preview)) return t("Reading label…");
    if (state.photos.some(shot => shot.preview.failed)) return t("Preview unavailable. You can still run full analysis.");
    if (plan.gaps.some(row => row.status === "conflict")) return t("Conflicting readings");
  }
  if (plan.ready) return t(recapture ? "Ready to reassess" : "Ready for analysis");
  if (!plan.hasClear) return t("Try a clearer photo.");
  if (recapture && recapture.key !== "package") return t("Check the new photo") + " · " + recapture.guide.title;
  if (plan.gaps.length === 1) {
    const gap = plan.gaps[0];
    const action = gap.status === "review" ? "Needs review" : gap.status === "weak" ? "Check quality" : "Capture needed";
    return t(action) + " · " + t(FIELD_LABELS[gap.key]);
  }
  return t("{n} gaps in coverage").replace("{n}", plan.gaps.length);
}

function updateCaptureState() {
  const enabled = $("#preview-ocr").checked;
  // Continuous capture stays local until the camera closes, even with preview enabled.
  if (!$("#live-camera").open) previews.sync(enabled ? state.photos.slice() : []);
  renderPreviews(enabled);
  const n = state.photos.length;
  const limit = photoLimit();
  $("#photo-count-sub").textContent = n ? `${n} / ${limit}` : "";
  const previewBusy = enabled && state.photos.some(shot => !shot.preview);
  $("#btn-proceed-analysis").disabled = n === 0 || readingPhotos || previewBusy;
  $("#shot-guide").disabled = readingPhotos || n >= limit;
  $("#shot-guide legend").textContent = selectedView ? t("Next photo") + " · " + t(selectedView === "bottom" ? "Date stamp" : SIDE_LABELS[selectedView]) : t("Choose a view for one photo, or upload several together.");
  for (const button of $$("#shot-guide button")) {
    button.setAttribute("aria-pressed", String(button.dataset.side === selectedView));
    const taken = state.photos.some(shot => shot.view === button.dataset.side);
    button.querySelector("strong").textContent = (taken ? "✓ " : "") + t(button.dataset.side === "bottom" ? "Date stamp" : SIDE_LABELS[button.dataset.side]);
  }
  for (const button of $$("#screen-capture .capture-actions button, #native-camera")) {
    button.disabled = readingPhotos || n >= limit;
  }
  const plan = capturePlan();
  const total = plan.rows.length, covered = total - plan.gaps.length;
  $("#capture-total").textContent = covered + " / " + total;
  $("#capture-progress").max = total;
  $("#capture-progress").value = covered;
  $("#capture-plan").toggleAttribute("data-ready", plan.ready);
  $("#capture-count").toggleAttribute("data-ready", plan.ready);
  renderCoverageRows($("#capture-fields"), plan.rows);
  $("#view-guide").textContent = previewBusy ? t("Finish the preview or turn it off to analyze now.")
    : captureHint(plan, n >= limit);
  $("#screen-capture .capture-actions").setAttribute("aria-busy", String(readingPhotos));
  $("#capture-count").textContent = readingPhotos ? t("Preparing photos…") : captureStatus(plan);
}

function onProceedToAnalysis() {
  const shots = collectAllShots();
  if (!shots.length || _analyzingBusy || $("#btn-proceed-analysis").disabled) return;
  runAnalysis(shots);
}

/* ============================================================
   ANALYZING
   ============================================================ */
function renderAnalysisProgress(shots, index, total, saved) {
  const status = total === 1 ? t("Reading photos") :
    t("Reading group {i} of {n}").replace("{i}", index + 1).replace("{n}", total);
  $("#batch-progress").textContent = status;
  $("#ring-fg").style.strokeDashoffset = String(RING_CIRCUMFERENCE * (1 - saved / shots.length));
  $("#ring-pct").textContent = saved + " / " + shots.length;
  $("#analyzing-steps").textContent = t("Photos saved");
}

async function sendPhotos(shots, target) {
  const formData = new FormData();
  if ($("#adaptive-ocr").checked) formData.append("adaptive_ocr", "true");
  if ($("#region-ocr").checked) formData.append("region_ocr", "true");
  if ($("#tiled-ocr").checked) formData.append("tiled_ocr", "true");
  if ($("#detector-ocr").checked) formData.append("detector_ocr", "true");
  if ($("#preprocess-ocr").checked) formData.append("preprocess_ocr", "true");
  shots.forEach(shot => {
    formData.append("files", shot.file, shot.name);
    formData.append("views", shot.view || "unknown");
  });
  if (target) {
    formData.append("target", target.key);
    formData.append("revision", target.revision);
  } else {
    formData.append("backend", "paddle");
    if ($("#compare-food").checked) formData.append("compare_food", "true");
    if (state.location) {
      formData.append("lat", String(state.location.lat));
      formData.append("lng", String(state.location.lng));
    }
    if (state.city) formData.append("city", state.city);
    if (state.pendingParentRun) formData.append("parent_run_id", state.pendingParentRun);
  }

  const path = target ? `/api/inspection/${target.runId}/recapture` : "/api/scan";
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 180000);
  try {
    const response = await authFetch(path, { method: "POST", body: formData, signal: controller.signal });
    const data = await response.json();
    if (!response.ok || data.error) {
      const detail = (typeof data.detail === "string" && data.detail) ||
        data.warnings?.[0] || data.error || "Scan failed";
      const error = new Error(detail);
      error.rejected = response.status === 422 || response.status === 413 || (response.ok && !!data.error);
      if (target && response.status === 409 && currentEntry()?.runId === target.runId) currentEntry().raw = null;
      throw error;
    }
    return data;
  } finally {
    clearTimeout(timer);
  }
}

async function runAnalysis(shots) {
  $("#capture-error").hidden = true;
  _analyzingBusy = true;
  showScreen("analyzing");
  let outcome;
  try {
    outcome = await Recapture.analyze(shots, CLOUD_APP, recapture, sendPhotos,
      (index, total, saved) => renderAnalysisProgress(shots, index, total, saved));
  } catch (err) {
    // Even a lost first response may follow a successful commit.
    $("#capture-error").textContent = t(err.rejected ? err.message : "Check History before trying again.");
    $("#capture-error").hidden = false;
    showScreen("capture");
    $("#capture-error").focus();
    return;
  } finally {
    _analyzingBusy = false;
  }
  await handleScanSuccess(outcome.result, shots, outcome.remaining, outcome.error);
}

function showUnconfirmedPhotos(shots, remaining, error) {
  const notice = $("#scan-notice");
  const review = $("#review-remaining");
  const uncertain = error && !error.rejected;
  const numbers = remaining.map(shot => shots.indexOf(shot) + 1).join(", ");
  const saved = shots.length - remaining.length;
  const message = [
    t("Photos saved so far") + " · " + saved + " / " + shots.length,
    t(uncertain ? "Photos not confirmed" : "Not included") + " · " + numbers,
    error?.rejected ? t(error.message) : "",
    t(uncertain ? "Check History before trying again." : "Check or replace these photos before adding them to this inspection."),
  ];
  notice.querySelector("p").textContent = message.filter(Boolean).join("\n");
  notice.hidden = false;
  review.hidden = !!uncertain || !canAppend();
  review.onclick = () => {
    if (!canAppend()) return;
    retakeFlow("", "package");
    state.photos = remaining;
    renderPhotoStrip();
    updateCaptureState();
    $("#photo-strip select")?.focus();
  };
  notice.focus();
}

/* ============================================================
    Scan result → history entry
    ============================================================ */
async function handleScanSuccess(data, shots, remaining, error) {
  state.currentRun = data;
  const c = data.compliance;
  const fields = c.fields || {};

  const entry = {
    id: data.inspection_id,
    runId: data.run_id || (data.result_file || "").split("/")[2] || null,
    date: recapture?.date || new Date().toISOString(),
    product: fields.product_name && fields.product_name.value ? fields.product_name.value : t("Unnamed product"),
    brand: identityValue(fields.brand),
    flavour: identityValue(fields.flavour),
    manufacturer: fields.manufacturer && fields.manufacturer.value ? fields.manufacturer.value : null,
    netQuantity: fields.net_quantity && fields.net_quantity.value ? fields.net_quantity.value : null,
    status: c.overall_status,
    passed: c.summary.passed,
    failed: c.summary.failed,
    review: (c.summary.review + (c.summary.not_assessable || 0)),
    submitted: false,
    reportGenerated: recapture ? currentEntry()?.reportGenerated || false : false,
    imageCount: (data.images || []).length,
    parentRunId: data.parent_run_id || null,
    followUp: data.follow_up || { status: "NONE" },
    raw: data,
  };
  state.pendingParentRun = null;
  recapture = null;

  state.currentHistoryId = entry.id;
  // Optimistically show, then sync authoritative history from MongoDB
  // so supervisor dashboard sees it instantly.
  const existingIdx = state.history.findIndex((h) => h.id === entry.id);
  if (existingIdx >= 0) state.history[existingIdx] = entry; else state.history.unshift(entry);
  cacheHistory();

  _findingsEditable = true;

  const recommendation = c.capture_recommendation;
  if (recommendation && recommendation.capture_required) {
    $("#capture-hint").textContent = recommendation.capture_instruction || recommendation.reason;
  }

  renderResult(data);
  showScreen("result");
  if (remaining.length) showUnconfirmedPhotos(shots, remaining, error);
  // Refresh authoritative state in background
  await syncHistoryFromServer();
  // Re-attach raw for current view after sync stripped it
  const refreshed = state.history.find((h) => h.id === entry.id);
  if (refreshed && state.currentRun === data && (!error || error.rejected)) refreshed.raw = data;
}

function stripBoxesForStorage(data) {
  // Keep enough raw evidence for the offline history viewer, while preventing
  // unusually dense labels from exhausting local browser storage.
  const clone = JSON.parse(JSON.stringify(data));
  (clone.images || []).forEach((img) => {
    delete img.preview_boxes;
    delete img.region_boxes;
    delete img.corrected_boxes;
    img.boxes = (img.boxes || []).slice(0, 200).map(({ text, confidence, bbox }) => ({ text, confidence, bbox }));
  });
  return clone;
}

async function openHistoryEntry(id, origin) {
  let entry = state.history.find((h) => h.id === id);
  if (!entry) return;
  state.resultOrigin = origin;
  state.currentHistoryId = id;
  // If raw was stripped from cache, fetch full result from server
  if (!entry.raw && entry.runId) {
    try {
      const response = await authFetch(`/api/result/${entry.runId}`);
      if (!response.ok) throw new Error("Inspection unavailable");
      entry.raw = await response.json();
      // Update cache entry
      const idx = state.history.findIndex((h) => h.id === id);
      if (idx >= 0) state.history[idx].raw = entry.raw;
    } catch (e) {
      toast(t("Could not load scan details"));
      return;
    }
  }
  state.currentRun = entry.raw;
  if (!state.currentRun) { toast(t("Scan details unavailable offline")); return; }
  // Historical case: findings are read-only — they were submitted/verified earlier.
  _findingsEditable = false;
  renderResult(entry.raw);
  showScreen("result");
}

/* ============================================================
   RESULT
   ============================================================ */
function renderResult(data) {
  $("#scan-notice").hidden = true;
  $("#review-remaining").onclick = null;
  state.evidenceIdx = 0;
  state.evidenceMode = "original";
  state.showOcrBoxes = false;
  state.activeEvidenceField = null;
  activateResultTab("summary");
  const entry = currentEntry();
  // The submit action only makes sense on a fresh, editable scan that hasn't
  // been pushed to the supervisor yet.
  const subBtn = $("#result-submit-report");
  if (subBtn) subBtn.style.display = (_findingsEditable && entry && !entry.submitted) ? "" : "none";
  renderSummary(data);
  renderFindings(data.compliance);
  renderEvidence(data.images || []);
}

/* ---------------- Summary ---------------- */
function renderReadings(images, kind) {
  const regional = kind === "regions", corrected = kind === "preprocessing";
  const panel = $(corrected ? "#sum-corrections" : regional ? "#sum-regions" : "#sum-ocr");
  const heading = corrected ? "Photo corrections" : regional ? "Region OCR" : "OCR readings";
  const only = corrected ? "Corrected copy only" : regional ? "Region only" : "Preview only";
  const missing = corrected ? "Correction unavailable" : regional ? "Region unavailable" : "Preview unavailable";
  const steps = {perspective: "Perspective", glare: "Glare reduction", contrast: "Adaptive contrast", orientation: "Text rotation"};
  const statuses = { agree: "Both readings agree", disagree: "Readings differ",
    region_only: "Region only", unavailable: "Region unavailable", weak: "Weak or ambiguous",
    not_detected: "Not detected", corrected_only: "Corrected copy only",
    full_only: "Full photo only", preview_only: "Preview only" };
  let differences = 0, unavailable = 0, single = 0;
  const sections = images.map((image, index) => {
    const audit = image[kind];
    if (!audit) return "";
    let title = `<h3>${esc(t("Image"))} ${index + 1}</h3>`;
    if (audit.status === "unavailable") {
      unavailable++;
      return title + `<p>${esc(t(corrected ? missing : "Preview unavailable. Used full OCR."))}</p>`;
    }
    if (corrected) {
      if (audit.status === "unchanged") return title + `<p>${esc(t("No correction needed"))}</p>`;
      const applied = audit.steps.map(step => t(steps[step]) + (step === "orientation" ? " " + audit.rotation_degrees + "°" : ""));
      title += `<p>${esc(applied.join(" · "))}</p>`;
    }
    if (regional && image.detector && !Object.values(audit).some(pair => pair.proposal)) {
      title += `<p>${esc(t(image.detector.status === "unavailable" ? "YOLO unavailable" : "No YOLO region used"))}</p>`;
    }
    const rows = Object.entries(regional ? audit : audit.fields).map(([key, pair]) => {
      if (pair.status === "disagree") differences++;
      if (pair.status === "unavailable") unavailable++;
      if (["preview_only", "region_only", "corrected_only"].includes(pair.status)) single++;
      const caution = ["disagree", "preview_only", "region_only", "corrected_only", "weak", "unavailable"].includes(pair.status);
      const cropLabel = pair.proposal ? "YOLO region OCR" : "Region OCR";
      const labels = regional || corrected ? {prior: "Earlier reading", candidate: corrected ? "Corrected copy" : cropLabel}
        : {full: "Full photo", preview: "Preview copy"};
      const superseded = !corrected && image.preprocessing?.fields?.[key]?.selected;
      const chosen = regional || corrected ? (pair.selected ? "candidate" : "prior")
        : (image.regions?.[key]?.selected ? null : pair.source);
      const cells = Object.entries(labels).map(([source, label]) => {
        const field = pair[source];
        const prices = source === "candidate" ? pair.prices : audit[source + "_prices"];
        const value = key === "mrp" && prices?.length > 1 ? prices.join(" / ") : field?.value;
        const empty = source === "candidate" && pair.status === "unavailable" ? "Region unavailable" : "Not detected";
        const reading = field ? esc(value) + " · " + Math.round(field.confidence * 100) + "%" : esc(t(empty));
        const selected = field && !superseded && chosen === source ? `<strong>${esc(t("Selected"))}</strong>` : "";
        return `<div><dt>${esc(t(label))}</dt>
          <dd>${reading}${selected}</dd></div>`;
      }).join("");
      return `<div class="catalogue-field"><div class="catalogue-heading"><b>${esc(t(FIELD_LABELS[key] || key))}</b>
        <span class="${caution ? "catalogue-caution" : ""}">${esc(t(statuses[pair.status]))}</span></div>
        <dl class="ocr-pair">${cells}</dl></div>`;
    });
    return title + (rows.join("") || esc(t(regional ? "No suitable region found" : "No value was extracted from the provided images.")));
  }).join("");
  panel.hidden = !sections;
  panel.open = false;
  const counts = [t(heading), t("Differences") + " " + differences];
  if (single) counts.push(t(only) + " " + single);
  if (unavailable) counts.push(t(missing) + " " + unavailable);
  $("summary", panel).textContent = counts.join(" · ");
  $("div", panel).innerHTML = `<p>${esc(t("Original readings and field confidence before officer corrections."))}</p>` + sections;
}

function renderSmallPrint(images) {
  const panel = $("#sum-tiles");
  const sections = images.map((image, index) => {
    if (!image.small_print && !image.ink) return "";
    const plans = [...Object.values(image.tiles || {}), ...Object.values(image.ink_regions || {})];
    const count = plans.filter(plan => plan.size).length;
    let rows = Object.entries(image.small_print || {}).map(([key, pair]) => {
      const values = pair.values || (pair.candidates || [pair.candidate]).map(field => field.value);
      const label = pair.status === "multiple_dates" ? "Multiple dates in one reading"
        : !pair.selected ? "Readings differ" : pair.candidate.tile === "full" ? "Full photo" : "Tile OCR";
      return `<div class="catalogue-field"><div class="catalogue-heading">
        <b>${esc(t(FIELD_LABELS[key] || key))}</b><span class="catalogue-caution">${esc(t(label))}</span>
        </div>${esc(values.map(value => key === "mrp" ? "₹" + value : value).join(" · "))}</div>`;
    }).join("");
    if (image.ink) {
      for (const [key, label] of [["date", "Manufactured or packed"], ["expiry", "Expiry or best before"]]) {
        const values = image.ink[key].map(field => field.value);
        if (values.length) rows += `<div class="catalogue-field"><b>${esc(t(label))}</b> · ${esc(values.join(" · "))}</div>`;
      }
      if (["ambiguous", "expiry_conflict", "review"].includes(image.ink.status)) {
        rows += `<p class="catalogue-caution">${esc(t("Check date labels on the original"))}</p>`;
      }
    }
    const unavailable = count < plans.length ? " · " + t("Region unavailable") : "";
    return `<h3>${esc(t("Image"))} ${index + 1} · ${esc(t("Areas read"))} ${count}${esc(unavailable)}</h3>
      ${rows || esc(t("No additional values found"))}`;
  }).join("");
  panel.hidden = !sections;
  panel.open = false;
  $("summary", panel).textContent = t("Small print");
  $("div", panel).innerHTML = `<p>${esc(t("Check the small print against the original photo."))}</p>${sections}`;
}

function renderSummary(data) {
  $("#tab-summary").classList.remove("enter");
  const c = data.compliance;
  const fields = c.fields || {};
  const images = data.images || [];
  const codes = $("#sum-codes");
  codes.replaceChildren();
  const identifiers = new Set();
  images.forEach((image, index) => {
    const scan = image.barcodes;
    if (!scan) return;
    const hints = (scan.ean13 || []).map(value => {
      identifiers.add(value);
      return "EAN-13 " + value;
    });
    if (scan.qr_detected) hints.push(t("QR code detected"));
    if (scan.unavailable) hints.push(t("Barcode check unavailable"));
    if (!hints.length) return;
    const line = document.createElement("div");
    line.textContent = t("Image") + " " + (index + 1) + " · " + hints.join(" · ");
    codes.append(line);
  });
  if (identifiers.size > 1) {
    const alert = document.createElement("strong");
    alert.textContent = t("Different EAN-13 codes. Check that all photos show the same product.");
    codes.prepend(alert);
  }
  codes.hidden = !codes.childElementCount;
  renderCatalogue($("#sum-catalogue"), data, LANG);
  renderReadings(images, "adaptive_ocr");
  renderReadings(images, "regions");
  renderReadings(images, "preprocessing");
  renderSmallPrint(images);
  const declarations = CaptureCoverage.assessed(c, images);
  const resolved = declarations.filter(row => row.covered);
  $("#result-coverage-total").textContent = resolved.length + " / " + declarations.length;
  renderCoverageRows($("#result-fields"), declarations, true);
  renderRecapture(data);
  const entry = currentEntry();
  const locText = state.location
    ? `${state.location.lat.toFixed(4)}, ${state.location.lng.toFixed(4)}`
    : t("Location unavailable");

  $("#sum-id").textContent = data.inspection_id;
  $("#sum-sub").textContent = `${fmtDate(entry ? entry.date : new Date().toISOString())} · ${locText}`;

  const total = c.summary.total_checks || (c.summary.passed + c.summary.failed + (c.summary.review + (c.summary.not_assessable || 0)));
  const verdict = $("#sum-verdict");
  if (c.overall_status === "NON-COMPLIANT") {
    verdict.className = "verdict bad";
    verdict.innerHTML = `<div class="verdict-ic">${ICONS.warn}</div><div><h2>${esc(t("Action Required"))}</h2><div class="v-sub">${esc(t("{failed} of {total} checks need attention").replace("{failed}", c.summary.failed).replace("{total}", total))}</div></div>`;
  } else if (c.overall_status === "REVIEW") {
    verdict.className = "verdict warn";
    verdict.innerHTML = `<div class="verdict-ic">${ICONS.warn}</div><div><h2>${esc(t("Needs Review"))}</h2><div class="v-sub">${esc(t("{review} of {total} checks need a second look").replace("{review}", (c.summary.review + (c.summary.not_assessable || 0))).replace("{total}", total))}</div></div>`;
  } else {
    verdict.className = "verdict ok";
    verdict.innerHTML = `<div class="verdict-ic">${ICONS.check}</div><div><h2>${esc(t("Compliant"))}</h2><div class="v-sub">${esc(t("All {total} checks passed").replace("{total}", total))}</div></div>`;
  }

  $("#sum-pass").textContent = c.summary.passed;
  $("#sum-fail").textContent = c.summary.failed;
  $("#sum-review").textContent = (c.summary.review + (c.summary.not_assessable || 0));

  // Follow-up banner for this entry (assigned by supervisor or auto-opened)
  try {
    const fuEntry = currentEntry();
    const fu = fuEntry ? fuEntry.followUp : null;
    let fuBanner = $("#sum-followup");
    const acted = officerActed(fu);
    if (fu && ["OPEN", "ASSIGNED", "IN_PROGRESS", "OVERDUE", "ESCALATED"].includes((fu.status || "NONE").toUpperCase())) {
      if (!fuBanner) {
        fuBanner = document.createElement("div");
        fuBanner.id = "sum-followup";
        fuBanner.className = "card";
        verdict.parentNode.insertBefore(fuBanner, verdict.nextSibling);
      }
      fuBanner.style.display = "";
      fuBanner.innerHTML = `
        <div class="card-head"><div class="card-ic ${acted ? "green" : "blue"}">${acted ? ICONS.check : ICONS.warn}</div><div class="card-title">${esc(t("Follow-up"))} · ${esc(fuStageLabel(fu) || fu.status || t("Open"))}</div></div>
        ${fuMetaBits(fuEntry)}
        <div class="quality-sub fu-banner-sub">${esc(fu.note || t("Supervisor requested a re-visit."))}</div>
        ${acted ? `<div class="fu-banner-done">${ICONS.check}<span>${esc(t("Outcome recorded — awaiting supervisor review"))}</span></div>`
        : `<div class="report-actions fu-banner-actions">
          <button class="btn btn-primary btn-sm" id="fu-case-open">${esc(t("Open case"))}</button>
          <button class="btn btn-outline btn-sm" id="fu-revisit">${ICONS.camera}<span>${esc(t("Start Re-visit"))}</span></button>
        </div>`}`;
      if (!acted) {
        const openBtn = $("#fu-case-open");
        if (openBtn) openBtn.addEventListener("click", () => { if (fuEntry.runId) openFollowupCase(fuEntry.runId, "result"); });
        const rv = $("#fu-revisit");
        if (rv) rv.addEventListener("click", () => { if (fuEntry.runId) startRevisit(fuEntry.runId, "result"); });
      }
    } else if (fuBanner) {
      fuBanner.style.display = "none";
      fuBanner.innerHTML = "";
    }
  } catch (e) { /* banner optional */ }

  // Product card
  const firstImg = images.find(im => im.image_id === fields.product_name?.image_id) || images[0];
  $("#sum-thumb").innerHTML = firstImg
    ? `<img src="${firstImg.annotated_url}" alt="Product thumbnail">`
    : ICONS.image;
  $("#sum-product-name").textContent = (fields.product_name && fields.product_name.value) || t("Product name not detected");
  $("#ocr-title-hint").hidden = !fields.product_name?.detected || fields.product_name.officer_verified;
  $("#review-title").hidden = !!fields.product_name?.officer_verified;

  const rowsEl = $("#sum-prod-rows");
  rowsEl.innerHTML = "";
  const prodRows = [
    ...["brand", "flavour"].filter(key => fields[key]?.detected)
      .map(key => ({ k: t(FIELD_LABELS[key]), f: fields[key] })),
    { k: t("Manufacturer"), f: fields.manufacturer },
    { k: t("Net Quantity"), f: fields.net_quantity },
    { k: t("MRP"), f: fields.mrp, money: true },
  ];
  const extraRows = [
    { k: t("Address"), f: fields.address },
    { k: t("Packing date"), f: fields.date },
    { k: t("Consumer care"), f: fields.consumer_care },
    { k: t("Country of origin"), f: fields.country_of_origin },
  ];
  prodRows.forEach((r) => rowsEl.appendChild(buildProdRow(r.k, r.f, r.money)));
  const extraWrap = document.createElement("div");
  extraWrap.className = "prod-extra";
  extraWrap.id = "sum-prod-extra";
  extraRows.forEach((r) => extraWrap.appendChild(buildProdRow(r.k, r.f, r.money)));
  rowsEl.appendChild(extraWrap);
  const moreBtn = $("#sum-view-more");
  moreBtn.classList.remove("open");
  moreBtn.firstChild.textContent = `${t("View more")} `;

  // Scan quality
  const qualities = images.map((img) => img.quality).filter(Boolean);
  const avg = (fn) => qualities.length ? Math.round(qualities.reduce((a, q) => a + fn(q), 0) / qualities.length) : 0;
  const imgQ = avg((q) => q.sharpness_score || 0);
  const textQ = avg((q) => q.contrast_score || 0);
  const ocrConfs = Object.keys(fields)
    .filter((k) => k !== "readability" && fields[k] && fields[k].detected)
    .map((k) => (fields[k].confidence || 0) * 100);
  const ocrQ = ocrConfs.length ? Math.round(ocrConfs.reduce((a, b) => a + b, 0) / ocrConfs.length) : 0;
  setMiniRing("ring-img", imgQ);
  setMiniRing("ring-text", textQ);
  setMiniRing("ring-ocr", ocrQ);
  const meanQ = Math.round((imgQ + textQ + ocrQ) / 3);
  const chip = $("#sum-quality-chip");
  if (meanQ >= 75) {
    chip.className = "mini-chip";
    chip.textContent = t("Good");
    $("#sum-quality-sub").textContent = t("Images are clear and readable");
  } else if (meanQ >= 50) {
    chip.className = "mini-chip amber";
    chip.textContent = t("Fair");
    $("#sum-quality-sub").textContent = t("Most images are readable, some could be clearer");
  } else {
    chip.className = "mini-chip red";
    chip.textContent = t("Poor");
    $("#sum-quality-sub").textContent = t("Images are unclear — consider retaking");
  }
  const glareQ = avg((q) => q.glare_score || 0);
  let tip;
  if (qualities.length && glareQ < 60) {
    tip = t("Tip: Avoid glare and shadows on the package for cleaner extraction.");
  } else if (imgQ <= textQ && imgQ <= ocrQ) {
    tip = t("Tip: Hold the camera steady and fill the frame with the package.");
  } else if (ocrQ <= textQ) {
    tip = t("Tip: Capture right and top views to improve detection of MRP and net quantity.");
  } else {
    tip = t("Tip: Front and back covers are enough when all declarations are visible.");
  }
  $("#sum-tip").innerHTML = `${ICONS.warn}<span>${esc(tip)}</span>`;

  // Coverage
  const captured = new Set(images.map(imageSide).filter(Boolean));
  const covGrid = $("#sum-cov-grid");
  covGrid.innerHTML = "";
  if (captured.size === 0 && images.length) {
    // Bulk/casual photos carry no side tags — show the photos themselves.
    $("#sum-cov-chip").textContent = `${images.length} ${t(images.length > 1 ? "photos" : "photo")}`;
    $("#sum-cov-chip").className = "mini-chip blue";
    images.forEach((img, i) => {
      const cell = document.createElement("div");
      cell.className = "cov-side";
      cell.innerHTML = `<div class="cov-photo"><img src="${img.annotated_url}" alt="${esc(t("Photo"))} ${i + 1}"></div><span>${esc(t("Photo"))} ${i + 1}</span>`;
      covGrid.appendChild(cell);
    });
  } else {
    $("#sum-cov-chip").textContent = `${captured.size} / 6`;
    $("#sum-cov-chip").className = "mini-chip " + (captured.size >= 6 ? "" : "blue");
    SIDES.forEach((side) => {
      const hit = captured.has(side);
      const cell = document.createElement("div");
      cell.className = "cov-side";
      cell.innerHTML = `<div class="cov-dot ${hit ? "hit" : "miss"}">${hit ? ICONS.check : ICONS.cross}</div><span>${esc(t(SIDE_LABELS[side]))}</span>`;
      covGrid.appendChild(cell);
    });
  }

  const panel = $("#tab-summary");
  void panel.offsetWidth;
  panel.classList.add("enter");
}

function identityValue(field) {
  return field?.detected && field.confidence >= .55 ? field.value : null;
}

function needsOcrReview(field) {
  return !field.officer_verified && (field.ocr_disputed || ["preview_only", "region_only", "corrected_only", "small_print_only", "disagree"].includes(field.ocr_status));
}

function buildProdRow(label, f, money) {
  const row = document.createElement("div");
  row.className = "kv-row";
  if (!f || !f.detected || f.value == null) {
    row.innerHTML = `<span class="k">${esc(label)}</span><span class="v missing">${esc(t("Not detected"))}</span>`;
  } else if (needsOcrReview(f) || (money && (f.confidence || 0) < 0.6) || (!money && f.confidence < .55)) {
    row.innerHTML = `<span class="k">${esc(label)}</span><span class="v unconfirmed">${money ? "₹" : ""}${esc(f.value)} (${esc(t("not confirmed"))})</span>`;
  } else {
    row.innerHTML = `<span class="k">${esc(label)}</span><span class="v">${money ? "₹" : ""}${esc(f.value)}</span>`;
  }
  return row;
}

function setMiniRing(id, pct) {
  const ring = document.getElementById(id);
  if (!ring) return;
  const clamped = Math.min(100, Math.max(0, pct));
  ring.classList.remove("ok", "mid", "low");
  ring.classList.add(clamped >= 75 ? "ok" : clamped >= 50 ? "mid" : "low");
  ring.style.strokeDasharray = String(MINI_RING_C);
  ring.style.strokeDashoffset = String(MINI_RING_C);
  requestAnimationFrame(() => requestAnimationFrame(() => {
    ring.style.strokeDashoffset = String(MINI_RING_C * (1 - clamped / 100));
  }));
  const label = document.getElementById(id + "-t");
  if (label) label.textContent = `${Math.round(clamped)}%`;
}

/* ---------------- Findings ---------------- */
function renderFindings(c) {
  const el = $("#findings-list");
  el.innerHTML = "";

  const fails = (c.checks || []).filter((r) => r.status === "FAIL");
  const conflicts = (c.conflicts || []).map((conf) => ({
    id: "conflict",
    label: "MRP consistency",
    status: "FAIL",
    reason: conf.message,
    field: { value: conf.values.map((v) => "₹" + v).join(", "), detected: true, confidence: null },
  }));
  const attention = [...fails, ...conflicts];
  const reviews = (c.checks || []).filter((r) => r.status === "REVIEW" || r.status === "NOT_ASSESSABLE");
  const verified = (c.checks || []).filter((r) => r.status === "PASS");

  if (_findingsEditable && isAssisted()) {
    const total = (c.checks || []).filter(isEditableDeclaration).length;
    const bar = document.createElement("div");
    bar.className = "assist-bar";
    bar.innerHTML = `${esc(t("Assisted check — confirm each value, correct where wrong."))} <b id="assist-count"></b>`;
    el.appendChild(bar);
    bar.dataset.total = String(total);
  }

  if (attention.length) {
    el.appendChild(buildFindGroup("bad", t("Needs Attention"), attention.length,
      isAssisted() && _findingsEditable ? "" : t("Review and resolve these issues"), attention));
  }
  if (reviews.length) {
    el.appendChild(buildFindGroup("warn", t("Needs Review"), reviews.length,
      isAssisted() && _findingsEditable ? "" : t("Detected with low confidence — officer verification recommended"), reviews));
  }
  if (verified.length) {
    el.appendChild(buildFindGroup("ok", t("Verified"), verified.length,
      isAssisted() && _findingsEditable ? "" : t("Extracted with sufficient confidence"), verified));
  }
  updateAssistProgress();
}

function updateAssistProgress() {
  const slot = $("#assist-count");
  if (!slot) return;
  const data = state.currentRun;
  if (!data || !data.compliance) { slot.textContent = ""; return; }
  const all = (data.compliance.checks || []).filter(isEditableDeclaration);
  const done = all.filter((r) => r.field && r.field.officer_verified).length;
  slot.textContent = t("{n} of {total} checked").replace("{n}", done).replace("{total}", all.length);
}

function buildFindGroup(tone, title, count, sub, items) {
  const group = document.createElement("div");
  group.className = "find-group";
  group.dataset.tone = tone;
  const icon = tone === "bad" ? ICONS.cross : tone === "warn" ? ICONS.warn : ICONS.check;
  group.innerHTML = `
    <div class="find-group-head">
      <div class="find-group-ic ${tone}">${icon}</div>
      <h3>${esc(title)} (${count})</h3>
    </div>
    ${sub ? `<div class="find-group-sub">${esc(sub)}</div>` : ""}
  `;
  items.forEach((row) => group.appendChild(buildFindCard(row)));
  return group;
}

function isEditableDeclaration(row) {
  return !["readability", "photo-quality", "conflict"].includes(row.id);
}

function inspectReading(key) {
  const row = $(`#findings-list [data-find-id="${key}"] .find-row`);
  if (!row) return;
  activateResultTab("details");
  if (!row.classList.contains("open")) row.click();
  row.focus({ preventScroll: true });
  row.scrollIntoView({ block: "center" });
}

// A visual crop of the original, using the selected field's projected box.
// Never draw over, recompress or save a new copy of the evidence.
function readingPhoto(row) {
  const field = row.field;
  const images = state.currentRun?.images || [];
  const index = images.findIndex(img => img.image_id && img.image_id === field?.image_id);
  const photo = images[index];
  const width = photo?.quality?.width, height = photo?.quality?.height;
  if (!photo?.original_url || !width || !height || field.bbox?.length !== 4) return null;
  const [x,y,r,b] = field.bbox;
  if (!(0 <= x && x < r && r <= width && 0 <= y && y < b && b <= height)) return null;
  const pad = Math.max(12, (b-y) * .6);
  const left = Math.max(0, x-pad), top = Math.max(0, y-pad);
  const w = Math.min(width, r+pad) - left, h = Math.min(height, b+pad) - top;
  const button = document.createElement("button");
  button.type = "button";
  button.className = "reading-photo";
  const crop = document.createElement("span");
  crop.style.aspectRatio = w + " / " + h;
  crop.style.maxWidth = Math.min(460, 148 * w/h) + "px";
  const img = document.createElement("img");
  img.alt = "";
  img.loading = "lazy";
  img.style.width = 100 * width/w + "%";
  img.style.left = -100 * left/w + "%";
  img.style.top = -100 * top/h + "%";
  img.onerror = () => { crop.hidden = true; };
  img.src = photo.original_url;
  crop.append(img);
  button.append(crop, t("View original") + " · " + t("Image") + " " + (index + 1));
  button.onclick = () => {
    state.evidenceIdx = index;
    state.evidenceMode = "original";
    state.activeEvidenceField = row.id;
    activateResultTab("evidence");
    renderEvidence(images);
    const tab = $('.tab-btn[data-tab="evidence"]');
    tab.focus({preventScroll:true});
    tab.scrollIntoView({block:"start"});
  };
  return button;
}

function buildFindCard(row) {
  const assisted = isAssisted() && _findingsEditable && isEditableDeclaration(row);
  const tone = row.status === "FAIL" ? "bad" : (row.status === "REVIEW" || row.status === "NOT_ASSESSABLE") ? "warn" : "ok";
  const chip = row.status === "FAIL" ? t("Required") : row.status === "NOT_ASSESSABLE" ? t("Capture needed") : row.status === "REVIEW" ? t("Unclear") : t("Verified");
  const f = row.field || {};
  const confPct = f.confidence == null ? null : Math.round(f.confidence * 100);
  const checked = !!f.officer_verified;

  const card = document.createElement("div");
  card.className = "find-card";
  card.dataset.findId = row.id;
  const hasValue = f.detected && f.value != null;
  const shortVal = !hasValue ? t("Not detected") : (row.id === "mrp" ? "₹" + f.value : String(f.value));
  card.innerHTML = `
    <button class="find-row" type="button">
      <div class="find-ic ${tone}">${findIconFor(row.id)}</div>
      <div class="find-main">
        <div class="find-top">
          <div class="find-label">${esc(row.label)}</div>
          <span class="find-chip ${tone}">${chip}</span>
        </div>
        <div class="find-val">${esc(shortVal)}${checked ? ` <span class="verify-tag">${ICONS.check} ${esc(t("checked"))}</span>` : ""}</div>
        <div class="find-reason">${esc(t(row.reason))}</div>
      </div>
      <svg class="find-chev" width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="m9 6 6 6-6 6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
    </button>
    <div class="find-detail">
      ${confPct == null ? "" : `<div class="find-conf">${esc(t("Confidence"))}: ${confPct}%${f.officer_verified ? ` · ${esc(t("officer-checked"))}` : ""}</div>`}
      ${assisted ? "" : (hasValue
        ? `<div>${esc(t("Detected value:"))}<div class="detected"><b>${esc(row.id === "mrp" ? "₹" + f.value : f.value)}</b>${confPct == null ? "" : ` · ${confPct}% ${esc(t("OCR confidence"))}`}</div>`
        : `<div>${esc(t("No value was extracted from the provided images."))}</div>`)}
      ${assisted ? `
      <div class="verify-block">
        <input class="verify-input" value="${esc(hasValue ? String(f.value) : "")}" placeholder="${esc(t("Enter correct value"))}" aria-label="Correct value for ${esc(row.label)}">
        <button class="verify-btn${checked ? " done" : ""}" type="button" title="Confirm value" aria-label="Confirm value"${checked ? " disabled" : ""}>${ICONS.check}</button>
      </div>
      <div class="verify-state">${checked ? `${ICONS.check} ${esc(t("Officer-checked"))}` : ""}</div>`
      : ""}
    </div>
  `;
  const btn = card.querySelector(".find-row");
  const detail = card.querySelector(".find-detail");
  const crop = readingPhoto(row);
  if (crop) detail.prepend(crop);
  btn.setAttribute("aria-expanded", String(assisted && tone !== "ok" && !checked));
  btn.addEventListener("click", () => {
    btn.classList.toggle("open");
    btn.setAttribute("aria-expanded", String(detail.classList.toggle("open")));
  });
  if (assisted) {
    // Auto-expand cards that still need officer attention.
    if (tone !== "ok" && !checked) {
      btn.classList.add("open");
      detail.classList.add("open");
    }
    const vbtn = card.querySelector(".verify-btn");
    const vinput = card.querySelector(".verify-input");
    if (vbtn) {
      vbtn.addEventListener("click", () => {
        if (!vbtn.disabled) confirmFinding(row, card);
      });
      if (vinput && checked) wireReverify(card, f);
    }
  }
  return card;
}

async function confirmFinding(row, card) {
  const run = state.currentRun;
  const entry = currentEntry();
  const input = card.querySelector(".verify-input");
  if (!entry?.runId || !run || !input || entry.submitted) {
    toast(t("Reopen the inspection before editing."));
    return;
  }
  const value = input.value.trim();
  if (!value) { toast(t("Enter correct value")); return; }
  const button = card.querySelector(".verify-btn");
  button.disabled = true;
  input.disabled = true;
  let saved;
  try {
    const response = await authFetch('/api/inspection/' + entry.runId + '/verify-field', {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ field: row.id, value, revision: run.revision ?? 0 }),
    });
    saved = await response.json();
    if (!response.ok || !saved.compliance) throw new Error(saved.detail || "Could not save correction");
  } catch (error) {
    input.disabled = false;
    button.disabled = false;
    toast(error.message || t("Could not save correction"));
    return;
  }

  const c = saved.compliance;
  run.compliance = c;
  run.revision = saved.revision;
  const cached = state.history.find((item) => item.runId === entry.runId);
  if (cached) {
    Object.assign(cached, {
      raw: run, status: c.overall_status, passed: c.summary.passed, failed: c.summary.failed,
      review: c.summary.review + (c.summary.not_assessable || 0),
      product: c.fields.product_name?.value || cached.product,
      manufacturer: c.fields.manufacturer?.value || cached.manufacturer,
      netQuantity: c.fields.net_quantity?.value || cached.netQuantity,
    });
  }
  if (state.currentRun !== run) return;
  const drafts = new Map();
  for (const other of document.querySelectorAll("#findings-list .find-card")) {
    const edit = other.querySelector(".verify-input");
    if (other !== card && edit && edit.value !== edit.defaultValue) {
      drafts.set(other.dataset.findId, edit.value);
    }
  }
  renderSummary(run);
  renderFindings(c);
  for (const other of document.querySelectorAll("#findings-list .find-card")) {
    const edit = other.querySelector(".verify-input");
    if (edit && drafts.has(other.dataset.findId)) {
      edit.value = drafts.get(other.dataset.findId);
      edit.dispatchEvent(new Event("input"));
    }
  }
  toast(t("Value confirmed"));
}

function wireReverify(card, f) {
  const vbtn = card.querySelector(".verify-btn");
  const vinput = card.querySelector(".verify-input");
  const vstate = card.querySelector(".verify-state");
  if (!vbtn || !vinput) return;
  vinput.addEventListener("input", () => {
    const typed = vinput.value.trim().replace(/^(₹|Rs\.?\s*)/i, "");
    const verified = String(f.officer_value ?? "").trim();
    if (typed !== verified) {
      vbtn.disabled = false;
      vbtn.classList.remove("done");
      if (vstate) vstate.innerHTML = "";
    } else {
      vbtn.disabled = true;
      vbtn.classList.add("done");
      if (vstate) vstate.innerHTML = `${ICONS.check} ${esc(t("Officer-checked"))}`;
    }
  });
}

/* ---------------- Evidence ---------------- */
function renderEvidence(images) {
  const viewer = $("#ev-image");
  const extracted = $("#ev-extracted");
  const grid = $("#ev-grid");
  const overlay = $("#ev-overlay");

  if (!images.length) {
    setEvDrop([], -1);
    $("#ev-count").textContent = "0 / 0";
    viewer.removeAttribute("src");
    overlay.innerHTML = "";
    extracted.innerHTML = `<div class="empty-note">${esc(t("No annotated images available."))}</div>`;
    grid.innerHTML = "";
    const subEmpty = $("#ev-extract-sub");
    if (subEmpty) subEmpty.textContent = t("No image");
    const accEmpty = $("#ev-accuracy");
    if (accEmpty) accEmpty.textContent = "AI OCR • —";
    return;
  }

  state.evidenceIdx = Math.min(state.evidenceIdx || 0, images.length - 1);
  const idx = state.evidenceIdx;
  const img = images[idx];

  setEvDrop(images, idx);
  $("#ev-count").textContent = `${idx + 1} / ${images.length}`;
  const isAnnotated = state.evidenceMode === "annotated";
  const source = isAnnotated ? img.annotated_url : (img.original_url || img.annotated_url);
  viewer.src = source;
  viewer.alt = `${isAnnotated ? "Annotated" : "Original"} evidence — ${imageLabel(img, idx)}`;
  $$(".ev-mode-btn").forEach((button) => button.classList.toggle("active", button.dataset.evidenceMode === state.evidenceMode));
  $("#ev-show-ocr").checked = state.showOcrBoxes;
  const viewerWrap = $("#ev-viewer");
  viewerWrap.classList.remove("swap");
  void viewerWrap.offsetWidth;
  viewerWrap.classList.add("swap");
  $("#ev-extract-sub").textContent = imageLabel(img, idx);
  $("#ev-full").href = source;

  extracted.innerHTML = "";
  const imgFields = img.fields || {};
  // Header accuracy badge — mean confidence of detected declarations.
  const detectedConfs = Object.keys(FIELD_LABELS)
    .filter((k) => k !== "readability")
    .map((k) => imgFields[k])
    .filter((f) => f && f.detected && f.confidence != null)
    .map((f) => Number(f.confidence) * 100);
  const accuracyEl = $("#ev-accuracy");
  if (accuracyEl) {
    accuracyEl.textContent = detectedConfs.length
      ? `AI OCR • ${Math.round(detectedConfs.reduce((a, b) => a + b, 0) / detectedConfs.length)}% ${t("confidence")}`
      : "AI OCR • —";
  }
  const EV_CHECK = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="10" fill="currentColor" opacity="0.18"/><path d="m8 12.5 2.7 2.7L16 9.5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const EV_WARN = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none"><path d="M12 3.5 22 20H2L12 3.5Z" fill="currentColor" opacity="0.2"/><path d="M12 3.5 22 20H2L12 3.5Z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M12 10v4.5M12 17.2v.01" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  const EV_INFO = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="1.8"/><path d="M12 11v5M12 7.8v.01" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  const formatVal = (key, raw) => {
    let s = String(raw ?? "");
    if (key === "mrp" && s && !/^(₹|Rs\.?|INR)/i.test(s.trim())) s = "₹" + s.trim();
    return esc(s).replace(/\n/g, "<br>");
  };
  let shown = 0;
  Object.keys(FIELD_LABELS).forEach((key) => {
    if (key === "readability") return;
    const f = imgFields[key];
    if (!f || (["brand", "flavour"].includes(key) && !f.detected)) return;
    shown += 1;
    const row = document.createElement("div");
    row.className = "ext-row evidence-field" + (state.activeEvidenceField === key ? " selected" : "");
    const confPct = Math.round((f.confidence || 0) * 100);
    let pill;
    if (!f.detected) {
      pill = `<span class="ev-conf na"><span class="ev-dash">—</span>${EV_INFO}</span>`;
    } else if (confPct >= 85 && !needsOcrReview(f)) {
      pill = `<span class="ev-conf high">${EV_CHECK}<b>${confPct}%</b></span>`;
    } else if (confPct >= 60) {
      pill = `<span class="ev-conf mid">${EV_WARN}<b>${confPct}%</b></span>`;
    } else {
      pill = `<span class="ev-conf low">${EV_WARN}<b>${confPct}%</b></span>`;
    }
    const val = !f.detected || f.value == null || String(f.value).trim() === ""
      ? `<span class="v not-detected">${esc(t("Not detected"))}</span>`
      : `<span class="v">${formatVal(key, f.value)}</span>`;
    const sources = {corrected: "Corrected copy", region: "Region OCR", preview: "Preview copy",
      full: "Full photo", tile: "Tile OCR", ink: "Ink stamp", stamp: "Full photo"};
    const source = f.ocr_source ? `<br><small>${esc(t(sources[f.ocr_source]))}</small>` : "";
    row.innerHTML = `<span class="k">${esc(t(FIELD_LABELS[key]))}${source}</span>${val}${pill}`;
    if (f.detected && f.bbox) {
      row.tabIndex = 0;
      row.setAttribute("role", "button");
      row.title = "Show this declaration on the image";
      row.setAttribute("aria-pressed", String(state.activeEvidenceField === key));
      const spotlight = () => {
        state.activeEvidenceField = state.activeEvidenceField === key ? null : key;
        for (const item of extracted.querySelectorAll("[aria-pressed]")) {
          const selected = item === row && state.activeEvidenceField === key;
          item.classList.toggle("selected", selected);
          item.setAttribute("aria-pressed", String(selected));
        }
        renderEvidenceOverlay(img, imgFields, overlay);
      };
      row.addEventListener("click", spotlight);
      row.addEventListener("keydown", (event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); spotlight(); } });
    }
    extracted.appendChild(row);
  });
  if (!shown) extracted.innerHTML = `<div class="empty-note">${esc(t("No text extracted from this image."))}</div>`;

  renderEvidenceOverlay(img, imgFields, overlay);

  const captured = new Set(images.map(imageSide).filter(Boolean));
  $("#ev-all-title").textContent = `${t("All Images")} (${images.length})`;
  $("#ev-all-chip").textContent = captured.size ? `${captured.size} / 6 ${t("captured")}` : `${images.length} ${t(images.length === 1 ? "photo" : "photos")}`;
  grid.innerHTML = "";
  images.forEach((im, i) => {
    const side = imageSide(im);
    const tile = document.createElement("button");
    tile.type = "button";
    tile.className = "ev-thumb" + (i === idx ? " selected" : "");
    tile.innerHTML = `
      <img src="${im.annotated_url}" alt="${esc(imageLabel(im, i))}">
      <span class="ev-tick">${ICONS.check}</span>
      <span class="ev-tag">${side ? esc(t(SIDE_LABELS[side])) : `#${i + 1}`}</span>`;
    tile.addEventListener("click", () => { state.evidenceIdx = i; renderEvidence(images); });
    grid.appendChild(tile);
  });
  if (!captured.size || !canAppend()) return;
  SIDES.filter((s) => !captured.has(s)).forEach((side) => {
    const tile = document.createElement("button");
    tile.type = "button";
    tile.className = "ev-add";
    tile.innerHTML = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg><span>${esc(t(SIDE_LABELS[side]))}</span>`;
    tile.addEventListener("click", () => retakeFlow(side));
    grid.appendChild(tile);
  });
}

function setEvDrop(images, idx) {
  const btn = $("#ev-select-btn");
  const panel = $("#ev-select-panel");
  const wrap = $("#ev-select-wrap");
  if (!wrap) return;
  wrap.classList.remove("open");
  if (btn) {
    const btnSpan = btn.querySelector("span");
    if (btnSpan) btnSpan.textContent = idx >= 0 ? imageLabel(images[idx], idx) : t("No images");
  }
  if (!panel) return;
  panel.innerHTML = images.length
    ? images.map((im, i) => `<button type="button" class="cdrop-opt${i === idx ? " sel" : ""}" data-val="${i}" role="option" aria-selected="${i === idx}"><span>${esc(imageLabel(im, i))}</span><span class="tick">${ICONS.check}</span></button>`).join("")
    : `<div class="cdrop-opt">${esc(t("No images"))}</div>`;
}
function closeOtherEvDrops(keep) {
  $$(".ev-controls .cdrop.open").forEach((c) => { if (c !== keep) c.classList.remove("open"); });
}

function renderEvidenceOverlay(img, fields, overlay) {
  overlay.innerHTML = "";
  const active = fields[state.activeEvidenceField];
  const [pass, area] = (active?.reading || "").split("-");
  const region = active?.ocr_source === "ink"
    ? (pass === "ink" ? img.ink_regions?.[area] : pass === "tile" ? img.tiles?.[area] : null)
    : active?.ocr_source === "tile" ? img.tiles?.[active.tile]
    : active?.ocr_source === "stamp" ? null : img.regions?.[state.activeEvidenceField];
  $("#ev-region-help").hidden = !region?.size;
  const width = Number(img.quality?.width) || 0;
  const height = Number(img.quality?.height) || 0;
  if (!width || !height) return;
  const addBox = (bbox, className, title) => {
    if (!Array.isArray(bbox) || bbox.length !== 4) return;
    const [x1, y1, x2, y2] = bbox.map(Number);
    if (![x1, y1, x2, y2].every(Number.isFinite) || x2 <= x1 || y2 <= y1) return;
    const box = document.createElement("span");
    box.className = `evidence-box ${className}`;
    box.style.left = `${(x1 / width) * 100}%`;
    box.style.top = `${(y1 / height) * 100}%`;
    box.style.width = `${((x2 - x1) / width) * 100}%`;
    box.style.height = `${((y2 - y1) / height) * 100}%`;
    box.title = title || "Detected OCR text";
    overlay.appendChild(box);
  };
  if (state.showOcrBoxes) (img.boxes || []).slice(0, 200).forEach((box) => addBox(box.bbox, "ocr", `${box.text || "OCR text"} (${Math.round((box.confidence || 0) * 100)}%)`));
  if (state.activeEvidenceField && fields[state.activeEvidenceField]?.bbox) {
    if (region?.size) addBox(region.bbox, "region", t(active.ocr_source === "tile" ? "Tile OCR" : region.proposal ? "YOLO region OCR" : "Region OCR"));
    addBox(fields[state.activeEvidenceField].bbox, "field", `${FIELD_LABELS[state.activeEvidenceField]} evidence`);
  }
}

function stepEvidence(dir) {
  const images = state.currentRun ? state.currentRun.images || [] : [];
  if (!images.length) return;
  state.evidenceIdx = ((state.evidenceIdx || 0) + dir + images.length) % images.length;
  renderEvidence(images);
}

function markCurrentReportGenerated() {
  const entry = state.history.find((h) => h.id === state.currentHistoryId);
  if (entry) {
    entry.reportGenerated = true;
    cacheHistory();
    // Mirror to the shared database so supervisors see it.
    if (entry.runId) authFetch(`/api/inspection/${entry.runId}/report`, { method: "POST" }).then(() => syncHistoryFromServer()).catch(() => {});
  }
}

/* ============================================================
   REPORT
   ============================================================ */
function currentEntry() {
  return state.history.find((h) => h.id === state.currentHistoryId) || null;
}

function renderReport() {
  const data = state.currentRun;
  if (!data) return;
  const c = data.compliance;
  const fields = c.fields || {};
  const entry = currentEntry();

  $("#rp-id").textContent = data.inspection_id;
  $("#rp-date").textContent = fmtDate(entry ? entry.date : new Date().toISOString());
  $("#rp-location").textContent = state.location
    ? `${state.location.lat.toFixed(4)}, ${state.location.lng.toFixed(4)}`
    : t("Location unavailable");
  $("#rp-product").textContent = (fields.product_name && fields.product_name.value) || t("Not detected");
  for (const key of ["brand", "flavour"]) {
    const value = identityValue(fields[key]);
    const output = $("#rp-" + key);
    output.parentElement.hidden = !value;
    output.textContent = value || "";
  }
  $("#rp-manufacturer").textContent = (fields.manufacturer && fields.manufacturer.value) || t("Not declared");
  $("#rp-officer").textContent = state.officer?.admin ? state.officer.name : state.officer ? `${state.officer.name} (${state.officer.id})` : "—";
  $("#rp-status").innerHTML = `<span class="status-chip ${c.overall_status}"><span class="status-dot"></span>${statusLabel(c.overall_status)}</span>`;

  $("#rp-pass").textContent = c.summary.passed;
  $("#rp-fail").textContent = c.summary.failed;
  $("#rp-review").textContent = (c.summary.review + (c.summary.not_assessable || 0));

  $("#rp-submit-note").textContent = entry && entry.submitted
    ? t("Already submitted to supervisor.")
    : t("Not yet submitted to your supervisor.");
}

let submitting = false;
async function submitToSupervisor() {
  const entry = currentEntry();
  if (!entry || submitting) return;
  if (entry.submitted) { toast(t("Report already submitted to supervisor.")); return; }
  const go = await confirmSheet(t("This syncs your verified findings and submits the report to the supervisor."), {
    title: t("Submit report?"), okLabel: t("Submit report"), danger: false,
  });
  if (!go || submitting || currentEntry()?.runId !== entry.runId) return;
  submitting = true;
  const controls = [$("#result-submit-report"), $("#btn-submit-supervisor")];
  controls.forEach(button => { button.disabled = true; });
  const note = $("#rp-submit-note");
  note.textContent = t("Submitting report…");
  const request = new AbortController();
  const timer = setTimeout(() => request.abort(), 30000);
  try {
    if (!entry.runId) throw new Error("Missing inspection");
    const response = await authFetch(`/api/inspection/${entry.runId}/submit`, {
      method: "POST", signal: request.signal,
    });
    if (!response.ok || (await response.json()).submitted !== 1) throw new Error("Unconfirmed submission");
  } catch {
    // A lost response can follow a committed write. Never replay a submission.
    const message = t("Submission not confirmed. Check History before trying again.");
    if (currentEntry()?.runId === entry.runId) note.textContent = message;
    toast(message);
    return;
  } finally {
    clearTimeout(timer);
    controls.forEach(button => { button.disabled = false; });
    submitting = false;
  }
  // A background history refresh can replace the original object while awaiting the server.
  const saved = state.history.find(item => item.runId === entry.runId);
  if (saved) saved.submitted = true;
  cacheHistory();
  if (currentEntry()?.runId === entry.runId) {
    renderRecapture(state.currentRun);
    renderEvidence(state.currentRun.images || []);
    $("#result-submit-report").style.display = "none";
    note.textContent = t("Submitted to supervisor.");
  }
  toast(t("Report submitted to supervisor"));
  renderHome();
  syncHistoryFromServer();
}

async function urlToBase64(url) {
  const resp = await fetch(url);
  const blob = await resp.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

async function downloadPdf() {
  const data = state.currentRun;
  if (!data) return;
  if (!window.jspdf) { toast(t("PDF library unavailable — check your connection.")); return; }

  const entry = currentEntry();
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 48;
  let y = 56;

  doc.setFillColor(10, 37, 64);
  doc.rect(0, 0, pageWidth, 64, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.text("CompliScan — Legal Metrology Inspection Report", margin, 38);
  doc.setTextColor(20, 33, 47);
  y = 92;

  const c = data.compliance;
  const fields = c.fields || {};
  // PDF is rendered with built-in Helvetica — keep its strings English.
  const enStatus = (s) => (s === "COMPLIANT" ? "Compliant" : s === "NON-COMPLIANT" ? "Flagged" : s === "REVIEW" ? "Review" : s);

  const kv = [
    ["Inspection ID", data.inspection_id],
    ["Date & time", fmtDate(entry ? entry.date : new Date().toISOString())],
    ["Location", state.location ? `${state.location.lat.toFixed(4)}, ${state.location.lng.toFixed(4)}` : "Not available"],
    ["Officer", state.officer?.admin ? state.officer.name : state.officer ? `${state.officer.name} (${state.officer.id})` : "—"],
    ["Product", (fields.product_name && fields.product_name.value) || "Not detected"],
    ...["brand", "flavour"].filter(key => identityValue(fields[key]))
      .map(key => [FIELD_LABELS[key], fields[key].value]),
    ["Manufacturer", (fields.manufacturer && fields.manufacturer.value) || "Not declared"],
    ["Overall status", enStatus(c.overall_status)],
  ];

  doc.setFontSize(10.5);
  kv.forEach(([k, v]) => {
    doc.setFont("helvetica", "bold");
    doc.text(`${k}:`, margin, y);
    doc.setFont("helvetica", "normal");
    const lines = doc.splitTextToSize(String(v), pageWidth - margin * 2 - 130);
    doc.text(lines, margin + 130, y);
    y += 20 + 13 * (lines.length - 1);
  });

  y += 6;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.text(`Findings — ${c.summary.passed} compliant, ${c.summary.failed} violations, ${(c.summary.review + (c.summary.not_assessable || 0))} needing review`, margin, y);
  y += 18;

  doc.setFontSize(10);
  c.checks.forEach((row) => {
    if (y > 760) { doc.addPage(); y = 56; }
    const ref = ruleRefOf(row.id);
    doc.setFont("helvetica", "bold");
    doc.text(row.status === "NOT_ASSESSABLE" ? "[RETAKE]" : "[" + row.status + "]", margin, y);
    doc.setFont("helvetica", "normal");
    doc.text(row.label + (ref ? ` (${ref})` : ""), margin + 62, y, { maxWidth: pageWidth - margin * 2 - 62 });
    y += 14;
    doc.setTextColor(107, 119, 135);
    const reasonLines = doc.splitTextToSize(row.reason, pageWidth - margin * 2 - 62);
    doc.text(reasonLines, margin + 62, y);
    doc.setTextColor(20, 33, 47);
    y += 12 * reasonLines.length + 6;
  });

  (c.conflicts || []).forEach((conf) => {
    if (y > 760) { doc.addPage(); y = 56; }
    doc.setFont("helvetica", "bold");
    doc.text("[FAIL]", margin, y);
    doc.setFont("helvetica", "normal");
    doc.text(`MRP consistency (Rule 6(1)(e)) — ${conf.message}`, margin + 62, y, { maxWidth: pageWidth - margin * 2 - 62 });
    y += 18;
  });

  const violationRows = c.checks.filter((r) => r.status === "FAIL" || r.status === "REVIEW" || r.status === "NOT_ASSESSABLE");
  if (violationRows.length || (c.conflicts || []).length) {
    y += 10;
    if (y > 700) { doc.addPage(); y = 56; }
    doc.setFont("helvetica", "bold");
    doc.setFontSize(12);
    doc.text("Findings requiring review or recapture", margin, y);
    y += 16;
    doc.setFontSize(10);
    violationRows.forEach((row) => {
      if (y > 760) { doc.addPage(); y = 56; }
      const ref = ruleRefOf(row.id);
      doc.setFont("helvetica", "bold");
      doc.text(`• ${row.label}${ref ? ` — ${ref}` : ""}`, margin, y);
      y += 13;
      doc.setFont("helvetica", "normal");
      doc.setTextColor(107, 119, 135);
      const lines = doc.splitTextToSize(row.reason || "", pageWidth - margin * 2 - 16);
      doc.text(lines, margin + 10, y);
      doc.setTextColor(20, 33, 47);
      y += lines.length * 12 + 4;
    });
    (c.conflicts || []).forEach((conf) => {
      if (y > 760) { doc.addPage(); y = 56; }
      doc.setFont("helvetica", "bold");
      doc.text(`• MRP consistency — Rule 6(1)(e)`, margin, y);
      y += 13;
      doc.setFont("helvetica", "normal");
      doc.setTextColor(107, 119, 135);
      const lines = doc.splitTextToSize(`${conf.message} (${(conf.values || []).map((v) => "Rs." + v).join(", ")})`, pageWidth - margin * 2 - 16);
      doc.text(lines, margin + 10, y);
      doc.setTextColor(20, 33, 47);
      y += lines.length * 12 + 4;
    });
  }

  y += 8;
  if (y > 700) { doc.addPage(); y = 56; }
  doc.setFont("helvetica", "italic");
  doc.setFontSize(9);
  doc.setTextColor(107, 119, 135);
  const discLines = doc.splitTextToSize(data.disclaimer || "", pageWidth - margin * 2);
  doc.text(discLines, margin, y);
  y += discLines.length * 12 + 6;
  if (data.legal_notice) {
    doc.setFontSize(8);
    const legalLines = doc.splitTextToSize(data.legal_notice, pageWidth - margin * 2);
    if (y + legalLines.length * 10 > 780) { doc.addPage(); y = 56; }
    doc.text(legalLines, margin, y);
    y += legalLines.length * 10 + 8;
  }

  const evidenceImgs = (data.images || []).filter((im) => im.annotated_url || im.original_url).slice(0, 3);
  for (let i = 0; i < evidenceImgs.length; i++) {
    const im = evidenceImgs[i];
    try {
      const b64 = await urlToBase64(im.annotated_url || im.original_url);
      const imgW = pageWidth - margin * 2;
      const imgH = imgW * 0.62;
      if (y + imgH + 40 > 790) { doc.addPage(); y = 56; }
      if (i === 0) {
        doc.setTextColor(20, 33, 47);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(11);
        doc.text(`Visual evidence (${evidenceImgs.length} label${evidenceImgs.length === 1 ? "" : "s"} · OCR-annotated)`, margin, y);
        y += 10;
      }
      doc.addImage(b64, "JPEG", margin, y + 4, imgW, imgH);
      y += imgH + 16;
    } catch (e) { /* skip broken image, keep going */ }
  }

  doc.save(`${data.inspection_id}.pdf`);
  toast(t("PDF downloaded"));
}

/* ============================================================
    HISTORY
    ============================================================ */
async function renderHistory(filter = "all") {
  const listEl = $("#history-list");
  const emptyEl = $("#history-empty");
  const chip = $(`#history-filters .filter-chip[data-filter="${filter}"]`);
  if (chip) {
    $$("#history-filters .filter-chip").forEach((c) => c.classList.remove("active"));
    chip.classList.add("active");
  }
  // Always refresh from server before painting so officer only sees own scans
  await syncHistoryFromServer();
  _historyFilter = filter;
  let items;
  if (filter === "FOLLOWUP") {
    const seen = new Set();
    items = [...(state.followups || []), ...state.history.filter(isFollowupOpen)]
      .filter((h) => { if (seen.has(h.runId)) return false; seen.add(h.runId); return true; })
      .sort((a, b) => fuDueMs(a.followUp) - fuDueMs(b.followUp));
  } else {
    items = [...state.history]
      .filter((h) => filter === "all" || h.status === filter)
      .sort((a, b) => new Date(b.date) - new Date(a.date));
  }

  listEl.innerHTML = "";
  emptyEl.classList.toggle("hidden", items.length > 0);
  emptyEl.textContent = filter === "all" ? t("No scans yet — your inspections will appear here.")
    : filter === "FOLLOWUP" ? t("No follow-ups assigned — you're all clear.")
    : t("No scans match this filter.");

  items.forEach((h) => {
    const fu = h.followUp || {};
    const fuOpen = isFollowupOpen(h);
    const row = document.createElement("div");
    row.className = "hist-item" + (fuOpen ? " fu-item" : "");
    row.innerHTML = `
      <div class="hist-thumb">${fuOpen ? ICONS.warn : ICONS.image}</div>
      <div class="hist-info">
        <div class="hn">${esc(h.product || t("Unnamed product"))}</div>
        <div class="hd">${[h.brand, h.flavour, fmtDate(h.date)].filter(Boolean).map((v) => esc(v)).join(" · ")}</div>
        ${fuOpen ? fuMetaBits(h) : ""}
      </div>
      <div class="hist-right">
        ${fuOpen && !officerActed(fu) ? `<button class="mini-btn" data-revisit="${esc(h.runId)}">${esc(t("Re-visit"))}</button>`
         : fuOpen ? `<span class="status-chip PENDING"><span class="status-dot"></span>${esc(t("Awaiting review"))}</span>`
                 : `<span class="status-chip ${esc(h.status)}"><span class="status-dot"></span>${esc(statusLabel(h.status))}</span>`}
      </div>
    `;
    row.addEventListener("click", (e) => {
      if (e.target.closest("[data-revisit]")) return;
      if (fuOpen) { openFollowupCase(h.runId, "history"); return; }
      openHistoryEntry(h.id, "history");
    });
    const rv = row.querySelector("[data-revisit]");
    if (rv) rv.addEventListener("click", (e) => { e.stopPropagation(); startRevisit(h.runId, "history"); });
    listEl.appendChild(row);
  });
}

/* ============================================================
    REVISIT — follow-up tracker (repurposed Reports tab)
    ============================================================ */
async function renderReports(filter) {
  if (filter) _revisitFilter = filter;
  const listEl = $("#reports-list");
  const emptyEl = $("#reports-empty");
  const chip = $(`#revisit-filters .filter-chip[data-filter="${_revisitFilter}"]`);
  if (chip) {
    $$("#revisit-filters .filter-chip").forEach((c) => c.classList.remove("active"));
    chip.classList.add("active");
  }
  await syncHistoryFromServer();

  const seen = new Set();
  const all = [...(state.followups || []), ...state.history].filter((h) => {
    if (!h.runId || seen.has(h.runId)) return false;
    const fu = h.followUp || {};
    const st = String(fu.status || "NONE").toUpperCase();
    const hadStage = !!fu.stage && fu.stage !== "none" || !!fu.resolution;
    if (!(isFollowupOpen(h) || (st === "RESOLVED" && hadStage))) return false;
    seen.add(h.runId);
    return true;
  });

  const prioRank = { high: 0, medium: 1, low: 2 };
  const sorted = all.sort((a, b) => {
    const fa = a.followUp || {}; const fb = b.followUp || {};
    const da = fuDueMs(fa); const dbb = fuDueMs(fb);
    if (da !== dbb) return da - dbb;
    return (prioRank[String(fa.priority || "medium").toLowerCase()] ?? 1)
      - (prioRank[String(fb.priority || "medium").toLowerCase()] ?? 1);
  });

  const items = sorted.filter((h) => {
    const fu = h.followUp || {};
    const stage = fuStageOf(fu);
    if (_revisitFilter === "all") return stage !== "resolved";
    if (_revisitFilter === "resolved") return stage === "resolved";
    if (_revisitFilter === "challan") return stage === "challan" || stage === "legal";
    return stage === _revisitFilter;
  });

  listEl.innerHTML = "";
  emptyEl.classList.toggle("hidden", items.length > 0);
  emptyEl.textContent = _revisitFilter === "all"
    ? t("No re-visit cases — you're all clear.")
    : _revisitFilter === "resolved" ? t("No resolved cases yet.") : t("No cases in this stage.");

  items.forEach((h) => {
    const resolved = String((h.followUp || {}).status || "").toUpperCase() === "RESOLVED";
    const row = document.createElement("div");
    row.className = "hist-item fu-item" + (resolved ? " fu-resolved-row" : "");
    row.innerHTML = `
      <div class="hist-thumb">${ICONS.camera}</div>
      <div class="hist-info">
        <div class="hn">${esc(h.product || t("Unnamed product"))}</div>
        <div class="hd">${[h.brand, h.flavour, fmtDate(h.date)].filter(Boolean).map((v) => esc(v)).join(" · ")}</div>
        ${fuMetaBits(h)}
      </div>
      <div class="hist-right">${ICONS.arrowRight}</div>
    `;
    row.addEventListener("click", () => openFollowupCase(h.runId, "reports"));
    listEl.appendChild(row);
  });
}

/* ============================================================
   PROFILE
   ============================================================ */
function renderProfile() {
  if (!state.officer) return;
  const initials = state.officer.name.trim().split(/\s+/).map((p) => p[0]).slice(0, 2).join("").toUpperCase();
  $("#profile-avatar").textContent = initials || "O";
  $("#profile-name").textContent = state.officer.name;
  $("#profile-role").textContent = state.officer.admin ? "Administrator" : `${t("Officer ID:")} ${state.officer.id}`;
  $("#profile-dept").textContent = state.officer.dept;
  $("#profile-sync-time").textContent = state.settings.lastSync
    ? `${t("Last synced")} ${fmtDate(state.settings.lastSync)}`
    : t("Not synced yet");
  paintAssistedSwitch();
  paintSettingsRow();
  paintLangSwitch();
}

function paintSettingsRow() {
  const sub = $("#profile-settings-sub");
  if (sub) sub.textContent = `${t("Default OCR engine")}: ${(state.settings.defaultBackend || "paddle").toUpperCase()}`;
}

function isAssisted() {
  return state.settings.assistedAnalysis !== false;
}

function paintAssistedSwitch() {
  const sw = $("#assisted-switch");
  if (!sw) return;
  const on = isAssisted();
  sw.classList.toggle("on", on);
  const sub = $("#profile-assisted-sub");
  if (sub) sub.textContent = on ? t("On — simplified findings + manual verification") : t("Off — full OCR explanations");
}

function paintLangSwitch() {
  const sw = $("#lang-switch");
  if (!sw) return;
  const hi = LANG === "hi";
  sw.classList.toggle("on", hi);
  const lab = sw.querySelector(".lang-lab");
  if (lab) lab.textContent = hi ? "हि" : "EN";
  const sub = $("#profile-lang-sub");
  if (sub) sub.textContent = hi ? "हिन्दी" : "English";
}

/* ============================================================
   Go
   ============================================================ */
document.addEventListener("DOMContentLoaded", boot);
})();
