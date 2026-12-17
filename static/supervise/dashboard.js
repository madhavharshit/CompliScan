(() => {
"use strict";

/* ================= utilities ================= */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (m) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[m]));

const authHeader = InspectionSession.headers;
const PREFS_KEY = "compliscan.sup.prefs";

/* staggered row reveals (0.35ms/index, capped) */
function stagger(scope) {
  try {
    scope.querySelectorAll(".tr-anim:not(.shown)").forEach((el, i) => {
      el.style.animationDelay = Math.min(i * 30, 320) + "ms";
      el.classList.add("shown");
    });
  } catch (e) { /* cosmetic only */ }
}

/* ============ i18n (English + Hindi) ============ */
let LANG = (() => {
  try { return localStorage.getItem(PREFS_KEY) === '"hi"' ? "hi" : "en"; } catch (e) { return "en"; }
})();
const HI = {
  "Accounts": "खाते", "Manage sign-in access for your team.": "टीम के खातों की पहुँच संभालें।",
  "Location capture is off for cloud inspections.": "क्लाउड जाँच में स्थान दर्ज करना बंद है।",
  "Brands": "ब्रांड", "Unspecified": "दर्ज नहीं", " pp": " प्रतिशत अंक",
  "Filter inspections by status, follow-up or priority.": "स्थिति, फ़ॉलो-अप या प्राथमिकता से जाँच फ़िल्टर करें।",
  "No matching scans in the latest 500": "नवीनतम 500 स्कैन में कोई मेल नहीं",
  "Details and filters use the latest 500 inspections. Totals cover the selected period.": "विवरण और फ़िल्टर नवीनतम 500 जाँच पर आधारित हैं। कुल संख्या चुनी अवधि की है।",
  "Supervisor dashboard": "पर्यवेक्षक डैशबोर्ड", "Dashboard": "डैशबोर्ड", "Workspace": "कार्यक्षेत्र",
  "Resources": "संसाधन", "Administration": "प्रशासन", "Menu": "मेन्यू",
  "Clear date": "तारीख हटाएँ", "Filter recent inspections by date": "तारीख के अनुसार हाल की जाँच फ़िल्टर करें",
  "No inspections on this date": "इस तारीख को कोई जाँच नहीं",
  "No flags on this date": "इस तारीख को कोई जाँच चिह्नित नहीं हुई",
  "Choose another day on the chart.": "चार्ट पर दूसरी तारीख चुनें।",
  "Daily activity": "दैनिक गतिविधि", "Inspections by brand": "ब्रांड के अनुसार जाँच",
  "Active": "सक्रिय", "Suspended": "निलंबित",
  "Activate": "सक्रिय करें",
  "No flags in this period": "इस अवधि में कोई जाँच चिह्नित नहीं हुई",
  "Inspection overview": "जाँच का सारांश", "Inspection period": "जाँच की अवधि",
  "Recent inspections": "हाल की जाँच", "All reports": "सभी रिपोर्ट", "Total scans": "कुल स्कैन",
  "No matching inspections": "कोई मिलती-जुलती जाँच नहीं", "No inspections in this period": "इस अवधि में कोई जाँच नहीं",
  "Scans from your officers will appear here.": "अधिकारियों के स्कैन यहाँ दिखेंगे।",
  "Clear the filters or choose another time period.": "फ़िल्टर हटाएँ या दूसरी अवधि चुनें।",
  "Compliance rate": "अनुपालन दर", "Quick access": "त्वरित पहुँच", "Open follow-ups": "खुले फ़ॉलो-अप",
  "Flagged reports": "चिह्नित रिपोर्ट", "Manage team": "टीम प्रबंधन", "Flagged": "चिह्नित",
  "Filter inspections": "जाँच फ़िल्टर करें", "Cities": "शहर", "Apply filters": "फ़िल्टर लगाएँ",
  "Filter options appear after the first inspection.": "पहली जाँच के बाद फ़िल्टर विकल्प दिखेंगे।",
  "Clear filters": "फ़िल्टर हटाएँ", "vs prior period": "पिछली अवधि की तुलना में",
  "Unable to load this view. Check your connection.": "पेज नहीं खुला। कनेक्शन जाँचें।", "Try again": "फिर कोशिश करें",
  "Chart unavailable. Open Reports to review inspections.": "चार्ट उपलब्ध नहीं। जाँच के लिए रिपोर्ट खोलें।",
  "GPS-tagged scans": "GPS-टैग स्कैन",
  "heat follows the selected overlay": "हीट चयनित ओवरले के अनुसार",
  "Heatmap": "हीटमैप",
  "Heatmap overlay": "हीटमैप ओवरले",
  "violation rate": "उल्लंघन दर",
  "Violation rate": "उल्लंघन दर",
  "Enforcement Pressure by City": "शहर अनुसार प्रवर्तन दबाव",
  "Open follow-ups and escalated cases vs compliance rate · from the live database": "खुले फ़ॉलो-अप व एस्केलेटेड केस बनाम अनुपालन दर · लाइव डेटाबेस से",
  "Scan volume vs violation rate per city · bubble size = violations · click a bubble to fly the map there": "शहर अनुसार स्कैन बनाम उल्लंघन दर · बबल आकार = उल्लंघन · क्लिक पर नक्शा वहाँ",
  "Failing declarations per 100 scans by city — the exact rule types driving each hot zone": "प्रति 100 स्कैन विफल घोषणाएँ — गरम ज़ोन के नियम",
  "Active officers per city vs open enforcement actions": "प्रति शहर सक्रिय अधिकारी बनाम खुले प्रवर्तन",
  "Active officers per city vs open enforcement actions · from the live database": "प्रति शहर सक्रिय अधिकारी बनाम खुले प्रवर्तन · लाइव डेटाबेस से",
  "Officer Activity by Region": "क्षेत्र अनुसार अधिकारी गतिविधि",
  "Interface language only — official documents and stored records keep English": "केवल इंटरफ़ेस भाषा — आधिकारिक दस्तावेज़ और रिकॉर्ड अंग्रेज़ी में रहेंगे",
  "Monitor. Analyze. Take Action.": "निगरानी करें। विश्लेषण करें। कार्रवाई करें।",
  "Compliance Dashboard": "अनुपालन डैशबोर्ड",
  "Reports": "रिपोर्ट",
  "View all scans per official with status": "अधिकारी अनुसार सभी स्कैनिंग स्थिति सहित देखें",
  "Case File": "केस फ़ाइल",
  "End-to-end follow-up and investigation tracking": "फ़ॉलो-अप और जाँच की पूरी ट्रैकिंग",
  "Inspection Report": "निरीक्षण रिपोर्ट",
  "Printable record — Print / Save as PDF": "प्रिंटযোগ्य रिकॉर्ड — प्रिंट / PDF सेव करें",
  "Products": "उत्पाद",
  "Rules": "नियम",
  "PCR 2011 reference — what OCR verifies and what it cannot": "PCR 2011 संदर्भ — OCR क्या सत्यापित करता है और क्या नहीं",
  "Map View": "नक्शा",
  "Zones, heat overlays and follow-up density": "ज़ोन, हीट ओवरले और फ़ॉलो-अप घनत्व",
  "Team Management": "टीम प्रबंधन",
  "Manage officers and groups across all cities": "सभी शहरों में अधिकारियों और समूहों का प्रबंधन",
  "Settings": "सेटिंग्स",
  "Account settings": "खाता सेटिंग",
  "Document": "दस्तावेज़",
  "Total Scans": "कुल स्कैनिंग",
  "Violations": "उल्लंघन",
  "Compliance Rate": "अनुपालन दर",
  "Brands Monitored": "निगरानी ब्रांड",
  "vs previous": "पिछली",
  "days": "दिन",
  "Loading": "लोड हो रहा है",
  "Loading…": "लोड हो रहा है…",
  "Preparing your dashboard…": "आपका डैशबोर्ड तैयार हो रहा है…",
  "CompliScan": "CompliScan",
  "New scans — Refresh": "नई स्कैनिंग — रीफ़्रेश",
  "Refresh": "रीफ़्रेश",
  "Filters": "फ़िल्टर",
  "Clear All": "सब हटाएँ",
  "All Cities": "सभी शहर",
  "All Categories": "सभी श्रेणियाँ",
  "All Brands": "सभी ब्रांड",
  "All Facilities": "सभी केंद्र",
  "All statuses": "सभी स्थितियाँ",
  "All follow-ups": "सभी फ़ॉलो-अप",
  "All priorities": "सभी प्राथमिकताएँ",
  "All Roles": "सभी भूमिकाएँ",
  "All Statuses": "सभी स्थितियाँ",
  "Needs Follow-up": "फ़ॉलो-अप आवश्यक",
  "Needs attention": "ध्यान आवश्यक",
  "Follow-ups": "फ़ॉलो-अप",
  "Follow-up": "फ़ॉलो-अप",
  "Status": "स्थिति",
  "Priority": "प्राथमिकता",
  "Location": "स्थान",
  "City": "शहर",
  "Cities": "शहर",
  "Official": "अधिकारी",
  "Officer": "अधिकारी",
  "Product": "उत्पाद",
  "Brand": "ब्रांड",
  "Category": "श्रेणी",
  "Scans": "स्कैनिंग",
  "Date": "दिनांक",
  "View": "देखें",
  "View All": "सभी देखें",
  "History": "इतिहास",
  "Actions": "कार्रवाई",
  "S.No": "क्र.",
  "Search product, brand, official...": "उत्पाद, ब्रांड, अधिकारी खोजें…",
  "No scans match.": "कोई स्कैनिंग नहीं मिली।",
  "No products match.": "कोई उत्पाद नहीं मिला।",
  "No data yet.": "अभी डेटा नहीं है।",
  "Compliant": "अनुपालन",
  "Non-Compliant": "अनुपालन नहीं",
  "Review": "समीक्षा",
  "Flagged": "चिह्नित",
  "At Risk": "जोखिम में",
  "Submitted": "प्रस्तुत",
  "Not submitted": "प्रस्तुत नहीं",
  "Submitted to supervisor": "पर्यवेक्षक को प्रस्तुत",
  "Generated, not yet submitted": "जनरेटेड, अभी प्रस्तुत नहीं",
  "Not generated yet": "अभी जनरेट नहीं हुआ",
  "View report": "रिपोर्ट देखें",
  "Export Report": "रिपोर्ट निर्यात",
  "Back to reports": "रिपोर्ट पर वापस",
  "Back to case": "केस पर वापस",
  "Back to details": "विवरण पर वापस",
  "Open reports": "रिपोर्ट खोलें",
  "Select a report from the Reports table to inspect it here.": "इसे यहाँ देखने के लिए रिपोर्ट तालिका से कोई रिपोर्ट चुनें।",
  "Follow-up Workflow": "फ़ॉलो-अप वर्कफ़्लो",
  "Track the progress of every stage — documents generate automatically.": "हर चरण की प्रगति ट्रैक करें — दस्तावेज़ अपने-आप बनते हैं।",
  "Follow-up Actions": "फ़ॉलो-अप कार्रवाई",
  "Additional Notes": "अतिरिक्त नोट्स",
  "+ Add Note": "+ नोट जोड़ें",
  "Close": "बंद करें",
  "Save": "सेव करें",
  "Write a case note...": "केस नोट लिखें…",
  "Case Timeline": "केस टाइमलाइन",
  "Chronological view of all actions, documents and updates.": "सभी कार्रवाई, दस्तावेज़ और अपडेट का कालक्रम।",
  "Case History": "केस इतिहास",
  "Every action on this case, newest first.": "इस केस की हर कार्रवाई, नवीनतम पहले।",
  "No events yet.": "अभी कोई घटना नहीं।",
  "No notes yet.": "अभी कोई नोट नहीं।",
  "Documents": "दस्तावेज़",
  "Every generated record on this case — open any of them to print or save as PDF.": "इस केस के सभी रिकॉर्ड — प्रिंट/PDF के लिए खोलें।",
  "Initiate Follow-up": "फ़ॉलो-अप आरंभ करें",
  "Initiate": "आरंभ करें",
  "Record Re-inspection": "पुनः-निरीक्षण दर्ज करें",
  "Mark as Resolved": "समाधान चिह्नित करें",
  "Reopen Case": "केस पुनः खोलें",
  "Reopen": "पुनः खोलें",
  "Mark Compliant": "अनुपालन चिह्नित करें",
  "Mark Non-Compliant": "अनुपालन-हीन चिह्नित करें",
  "Compliant or still non-compliant?": "अनुपालन या अभी भी उल्लंघन?",
  "Generate Challan": "चालान बनाएँ",
  "Mark Challan Paid": "चालान भुगतान चिह्नित करें",
  "Generate Legal Notice": "कानूनी नोटिस बनाएँ",
  "Challan": "चालान",
  "Legal Notice": "कानूनी नोटिस",
  "Notice": "नोटिस",
  "Verification": "सत्यापन",
  "Re-inspection": "पुनः-निरीक्षण",
  "Escalation": "एस्केलेशन",
  "Inspection": "निरीक्षण",
  "Overview": "अवलोकन",
  "Assigned Officer": "नामित अधिकारी",
  "Inspecting Officer": "निरीक्षण अधिकारी",
  "Response Due": "उत्तर की समय-सीमा",
  "Previous Stage": "पिछला चरण",
  "Stage": "चरण",
  "Completed": "पूर्ण",
  "Pending": "लंबित",
  "In progress": "प्रगति में",
  "Pending review": "समीक्षा लंबित",
  "Saved.": "सेव हुआ।",
  "Saving…": "सेव हो रहा है…",
  "Note added": "नोट जोड़ा गया",
  "Case resolved": "केस समाधान",
  "Case reopened": "केस पुनः खुला",
  "Challan generated": "चालान बना",
  "Notice re-sent": "नोटिस पुनः भेजा",
  "Follow-up initiated — notice sent to the enterprise": "फ़ॉलो-अप आरंभ — उद्यम को नोटिस भेजा गया",
  "Marked compliant — ready for your review": "अनुपालन चिह्नित — आपकी समीक्षा हेतु",
  "Marked non-compliant — challan ready": "उल्लंघन चिह्नित — चालान तैयार",
  "Escalated to legal — notice generated": "कानूनी विभाग को भेजा — नोटिस बना",
  "Challan marked paid — case closed": "चालान भुगतान चिह्नित — केस बंद",
  "Enter a challan amount greater than zero.": "शून्य से अधिक चालान राशि दर्ज करें।",
  "Write a note first.": "पहले नोट लिखें।",
  "Key Insights": "मुख्य अंतर्दृष्टि",
  "Immediate Attention": "तत्काल ध्यान",
  "Recommended Actions": "अनुशंसित कार्रवाई",
  "Top Violation Categories": "प्रमुख उल्लंघन श्रेणियाँ",
  "Share of total violations": "कुल उल्लंघन में हिस्सा",
  "Violation Ratio by Brand": "ब्रांड अनुसार उल्लंघन अनुपात",
  "% of scanned products with violations": "उल्लंघन वाले स्कैन किए उत्पादों का %",
  "Violations vs Scan Volume by Brand": "ब्रांड अनुसार उल्लंघन बनाम स्कैन संख्या",
  "Compliance History Tracker": "अनुपालन इतिहास ट्रैकर",
  "No data yet": "अभी डेटा नहीं",
  "Live Violation Map": "लाइव उल्लंघन नक्शा",
  "Offense Density by Zone": "ज़ोन अनुसार अपराध घनत्व",
  "Violations vs compliance rate per city · click a bubble to drill into the map": "शहर अनुसार उल्लंघन बनाम अनुपालन दर · बबल पर क्लिक करें",
  "Hot & Cold Zones": "गरम व ठंडे ज़ोन",
  "Flag-Type Severity Index": "फ़्लैग-प्रकार गंभीरता सूचकांक",
  "Failing declarations per 100 scans by city (severity index = violations + 0.5×review)": "शहर अनुसार प्रति 100 स्कैन विफल घोषणाएँ",
  "Outcome Mix by Zone": "ज़ोन अनुसार परिणाम मिश्रण",
  "Compliant / review / non-compliant split per city · toggle legend to isolate a verdict": "शहर अनुसार विभाजन · लेजेंड से छाँटें",
  "Scan volume": "स्कैन संख्या",
  "Violation rate": "उल्लंघन दर",
  "Violations": "उल्लंघन",
  "Offense density": "अपराध घनत्व",
  "Violations / scan": "उल्लंघन / स्कैन",
  "Review / scan": "समीक्षा / स्कैन",
  "flagged": "चिह्नित",
  "scans": "स्कैन",
  "Officer Activity by Region": "क्षेत्र अनुसार अधिकारी गतिविधि",
  "Active officers per city vs open enforcement actions — click a city to drill": "प्रति शहर सक्रिय अधिकारी बनाम खुले प्रवर्तन — शहर पर क्लिक करें",
  "Officers": "अधिकारी",
  "Open cases": "खुले केस",
  "Challans unpaid": "अभुगतान चालान",
  "Heatmap:": "हीटमैप:",
  "Off": "बंद",
  "Severity": "गंभीरता",
  "All": "सभी",
  "Scan Density": "स्कैन घनत्व",
  "Last 7 days": "पिछले 7 दिन",
  "Last 30 days": "पिछले 30 दिन",
  "Last 90 days": "पिछले 90 दिन",
  "Total Officers": "कुल अधिकारी",
  "Active Officers": "सक्रिय अधिकारी",
  "Pending accounts": "लंबित खाते",
  "Add Officer": "अधिकारी जोड़ें",
  "Add New Officer": "नया अधिकारी",
  "Edit Officer": "अधिकारी संपादित करें",
  "Save Changes": "बदलाव सेव करें",
  "Cancel": "रद्द करें",
  "Search by name, ID, email, phone, or city...": "नाम, आईडी, ईमेल, फ़ोन या शहर से खोजें…",
  "Remove": "हटाएँ",
  "Edit Details": "विवरण संपादित करें",
  "Set Active": "सक्रिय करें",
  "Set On Leave": "अवकास पर सेट करें",
  "Suspend": "निलंबित करें",
  "more officer": "और अधिकारी",
  "more officers": "और अधिकारी",
  "No officers match these filters.": "कोई अधिकारी फ़िल्टर से मेल नहीं खाता।",
  "Name": "नाम",
  "Role": "भूमिका",
  "ID": "आईडी",
  "Contact": "संपर्क",
  "Showing": "दिखा रहे हैं",
  "of": "में से",
  "Deployment": "तैनाती",
  "Change Password": "पासवर्ड बदलें",
  "Current password": "वर्तमान पासवर्ड",
  "New password (min 8 characters)": "नया पासवर्ड (न्यूनतम 8 अक्षर)",
  "Update": "अपडेट करें",
  "Language": "भाषा",
  "Interface language": "इंटरफ़ेस भाषा",
  "English": "अंग्रेज़ी",
  "Hindi": "हिन्दी",
  "Print / Save as PDF": "प्रिंट / PDF सेव करें",
  "Download JSON": "JSON डाउनलोड",
  "Findings": "निष्कर्ष",
  "Declaration": "घोषणा",
  "Rule": "नियम",
  "AI value": "AI मान",
  "Officer value": "अधिकारी मान",
  "No violations recorded.": "कोई उल्लंघन दर्ज नहीं।",
  "No checks recorded.": "कोई जाँच दर्ज नहीं।",
  "Visual evidence": "दृश्य साक्ष्य",
  "No GPS-tagged scans yet — allow location on the officer device": "अभी कोई GPS-टैग स्कैन नहीं — अधिकारी डिवाइस में स्थान की अनुमति दें",
  "No GPS-tagged scans yet. Scans with location appear here as pins.": "अभी कोई GPS-टैग स्कैन नहीं। स्थान वाले स्कैन यहाँ दिखेंगे।",
  "Map library failed to load — check your connection.": "नक्शा लाइब्रेरी लोड नहीं हुई — कनेक्शन जाँचें।",
  "Could not load data. Is the server running?": "डेटा लोड नहीं हो सका। सर्वर चल रहा है?",
  "Select a case first.": "पहले केस चुनें।",
  "Select a report first.": "पहले रिपोर्ट चुनें।",
  "has not been generated yet for this case.": "इस केस के लिए अभी जनरेट नहीं हुआ है।",
  "This follow-up was auto-opened": "यह फ़ॉलो-अप स्वतः खुला था",
  "Re-inspection found the enterprise": "पुनः-निरीक्षण में पाया गया",
  "The notice has been generated. Awaiting response from the enterprise.": "नोटिस जनरेट हो चुका है। उद्यम की प्रतीक्षा।",
  "is unpaid. Confirm payment when received, or escalate to legal.": "अभुगतान है। मिलने पर पुष्टि करें, या कानूनी विभाग को भेजें।",
  "Officer Verification": "अधिकारी सत्यापन",
  "Detected Issues": "पकड़े गए मुद्दे",
  "Previous Reports": "पिछली रिपोर्ट",
  "No similar violations found in this region.": "इस क्षेत्र में समान उल्लंघन नहीं मिले।",
  "No re-visits recorded yet.": "अभी कोई पुनः-निरीक्षण दर्ज नहीं।",
  "No challan on this case yet.": "इस केस में अभी कोई चालान नहीं।",
  "No legal notice on this case yet.": "इस केस में अभी कोई कानूनी नोटिस नहीं।",
  "No similar violations found in this region": "इस क्षेत्र में समान उल्लंघन नहीं मिले",
  "Nothing needs attention.": "किसी ध्यान की आवश्यकता नहीं।",
  "Register officers under Team Management, then every scan from the officer app appears here automatically.": "टीम प्रबंधन में अधिकारी पंजीकृत करें, फिर अधिकारी ऐप की हर स्कैनिंग यहाँ दिखेगी।",
  "Officer scans": "अधिकारी स्कैन",
  "Officer roster": "अधिकारी सूची",
  "No events yet — initiate the follow-up to start the trail.": "अभी कोई घटना नहीं — फ़ॉलो-अप आरंभ करें।",
  "Awaiting re-inspection": "पुनः-निरीक्षण प्रतीक्षित",
  "Awaiting supervisor review": "पर्यवेक्षक समीक्षा प्रतीक्षित",
  "Legal proceedings": "कानूनी कार्यवाही",
  "No Case": "कोई केस नहीं",
  "Follow-up: Open": "फ़ॉलो-अप: खुला",
  "Under Review": "समीक्षा में",
  "Challan Issued · Unpaid": "चालान जारी · अभुगतान",
  "Escalated — Legal": "कानूनी विभाग को भेजा गया",
  "Resolved": "समाधान",
  "Not started": "आरंभ नहीं",
  "Action Required": "कार्रवाई आवश्यक",
  "Escalated": "एस्केलेटेड",
  "Closed": "बंद",
  "Officer removed": "अधिकारी हटाया गया",
  "Sign out": "साइन आउट",
  "Sign out of CompliScan?": "CompliScan से साइन आउट करें?",
  "You will need to sign in again.": "आपको फिर साइन इन करना होगा।",
  "Remove officer": "अधिकारी हटाएँ",
  "Their past scans stay on record.": "उनकी पुरानी स्कैनिंग रिकॉर्ड में रहेंगी।",
  "Password updated. Signing out…": "पासवर्ड अपडेट। साइन आउट…",
  "New password must be at least 8 characters.": "नया पासवर्ड कम से कम 8 अक्षर का होना चाहिए।",
  "Could not update password.": "पासवर्ड अपडेट नहीं हो सका।",
  "Language saved": "भाषा सेव हुई",
  "Could not save language.": "भाषा सेव नहीं हुई।",
  "Language": "भाषा",
  "Open": "खोलें",
  "open": "खोलें",
  "Inspection Date": "निरीक्षण दिनांक",
  "Report ID": "रिपोर्ट आईडी",
  "Inspection ID": "निरीक्षण आईडी",
  "Inspecting officer": "निरीक्षण अधिकारी",
  "Inspecting Officer": "निरीक्षण अधिकारी",
  "Response Due": "उत्तर समय-सीमा",
  "Assigned Officer": "नामित अधिकारी",
  "Re-inspection": "पुनः-निरीक्षण",
  "Challan No": "चालान क्रमांक",
  "Amount": "राशि",
  "Payment": "भुगतान",
  "Unpaid": "अभुगतान",
  "Paid": "भुगतान हुआ",
  "Legal Ref": "कानूनी संदर्भ",
  "Resolution": "समाधान",
  "Closed On": "बंद दिनांक",
  "Case Resolved": "केस समाधान",
  "This investigation is closed. Reopen it if the issue returns.": "जाँच बंद है। मुद्दा लौटे तो पुनः खोलें।",
  "Stage 1: Initiation": "चरण 1: आरंभ",
  "Stage 2: Notice & Response": "चरण 2: नोटिस व उत्तर",
  "Stage 3: Challan": "चरण 3: चालान",
  "Stage 4: Verification & Review": "चरण 4: सत्यापन व समीक्षा",
  "Stage 6: Legal Escalation": "चरण 6: कानूनी एस्केलेशन",
  "No follow-up yet.": "अभी कोई फ़ॉलो-अप नहीं।",
  "Initiating auto-assigns the inspecting officer and sends the first notice with a 7-day system response deadline.": "आरंभ पर निरीक्षण अधिकारी स्वतः नामित होते हैं और 7-दिवसीय नोटिस भेजा जाता है।",
  "Notice sent to the enterprise — track the response and re-inspection. If still non-compliant, raise a challan.": "उद्यम को नोटिस भेजा गया — उत्तर व पुनः-निरीक्षण ट्रैक करें। उल्लंघन रहे तो चालान बनाएँ।",
  "Re-inspection shows the enterprise is compliant. Review the outcome and close the case.": "पुनः-निरीक्षण में उद्यम अनुपालन में। परिणाम देखकर केस बंद करें।",
  "Challan raised and payable. Confirm payment when received — or escalate to legal if it stays unpaid.": "चालान जारी। भुगतान मिले पर पुष्टि करें — अन्यथा कानूनी विभाग को भेजें।",
  "Unpaid challan escalated to legal. A legal notice has been generated — close the case when proceedings conclude.": "अभुगतान चालान कानूनी विभाग को भेजा गया — कार्यवाही पूर्ण पर केस बंद करें।",
  "Inspecting Officer": "निरीक्षण अधिकारी",
  "Report Status": "रिपोर्ट स्थिति",
  "SLA": "SLA",
  "remaining": "शेष",
  "overdue": "अतिवादे",
  "days": "दिन",
  "document": "दस्तावेज़",
  "documents": "दस्तावेज़",
  "Case documents auto-generate as the case moves — ": "केस दस्तावेज़ अपने-आप बनते हैं — ",
  "View in Documents": "दस्तावेज़ों में देखें",
  "Open Printable Report": "प्रिंटयोग्य रिपोर्ट खोलें",
  "Updated inspection available": "अद्यतन निरीक्षण उपलब्ध",
  "re-visit on": "पुनः-निरीक्षण",
  "Open Updated Report": "अद्यतन रिपोर्ट खोलें",
  "re-visits total": "कुल पुनः-निरीक्षण",
  "Findings — Legal Basis": "निष्कर्ष — कानूनी आधार",
  "Findings": "निष्कर्ष",
  "Re-visit of": "का पुनः-निरीक्षण",
  "Product / generic name": "उत्पाद / सामान्य नाम",
  "Net quantity": "शुद्ध मात्रा",
  "MRP": "एमआरपी",
  "Month / year date declaration": "माह/वर्ष घोषणा",
  "Consumer-care contact details": "उपभोक्ता सहायता संपर्क",
  "Overall declaration readability": "घोषणा वाचनीयता",
  "Manufacturer / packer / importer declaration": "निर्माता / पैकर / आयातक घोषणा",
  "Manufacturer / packer / importer address": "निर्माता / पैकर / आयातक पता",
  "Recorded Violations": "दर्ज उल्लंघन",
  "Visual Evidence (OCR-annotated labels)": "दृश्य साक्ष्य (OCR-एनोटेटेड लेबल)",
  "Highlighted regions correspond to the declarations above.": "हाइलाइट क्षेत्र उपरोक्त घोषणाओं से संबंधित हैं।",
  "No scans in this filter.": "इस फ़िल्टर में कोई स्कैन नहीं।",
  "Violations by Region": "क्षेत्र अनुसार उल्लंघन",
  "Scans by city": "शहर अनुसार स्कैन",
  "Compliance rate": "अनुपालन दर",
  "Compliant": "अनुपालन",
  "Non-compliant": "अनुपालन-हीन",
  "Review": "समीक्षा",
  "flag": "फ़्लैग",
  "flags": "फ़्लैग",
  "flag count": "फ़्लैग संख्या",
  "Total": "कुल",
  "flagged": "चिह्नित",
  "scans": "स्कैन",
  "Violations per city": "प्रति शहर उल्लंघन",
  "No GPS pins in this window.": "इस अवधि में कोई GPS पिन नहीं।",
  "No zones with enough data.": "पर्याप्त डेटा वाले ज़ोन नहीं।",
  "Per-officer counts, open enforcement states and compliance rate by city — from the live database.": "शहर अनुसार अधिकारी संख्या, खुले प्रवर्तन और अनुपालन दर — लाइव डेटाबेस से।",
  "Compliance %": "अनुपालन %",
  "per 100 scans": "प्रति 100 स्कैन",
};
function t(s) { return LANG === "hi" ? (HI[s] || s) : s; }
/* data labels — translated on render from a live vocabulary of values seen in DB */
const HI_DATA = {
  "COMPLIANT": "अनुपालन", "NON-COMPLIANT": "अनुपालन-हीन", "REVIEW": "समीक्षा",
  "Delhi": "दिल्ली", "Mumbai": "मुंबई", "Bengaluru": "बेंगलुरु", "Chennai": "चेन्नई",
  "Kolkata": "कोलकाता", "Hyderabad": "हाइदराबाद", "Pune": "पुणे", "Ahmedabad": "अहमदाबाद",
  "Jaipur": "जयपुर", "Lucknow": "लखनऊ", "Kochi": "कोची", "Bhopal": "भोपाल",
  "Patna": "पटना", "Guwahati": "गुवाहाटी", "Chandigarh": "चंडीगढ़", "Patiala": "पटियाला",
  "Sawaransh": "सवरान्श", "Namrata": "नम्रता", "Yashit": "यशित", "R. Sharma": "आर. शर्मा",
  "Arjun Mehta": "अर्जुन मेहता", "Kavya Iyer": "काव्या अय्यर", "Rohit Bansal": "रोहित बंसल",
  "Harshit": "हर्षित", "Test Officer": "परीक्षण अधिकारी", "Supervisor": "पर्यवेक्षक",
  "Delhi NCR Zone": "दिल्ली एनसीआर ज़ोन", "Mumbai Zone": "मुंबई ज़ोन", "Bengaluru Zone": "बेंगलुरु ज़ोन",
  "Hyderabad Zone": "हाइदराबाद ज़ोन", "Kolkata Zone": "कोलकाता ज़ोन", "Chennai Zone": "चेन्नई ज़ोन",
  "Legal Metrology Department": "विधि मापशास्त्र विभाग", "Inspector": "निरीक्षक",
};
function dval(v) { if (v == null) return v; const s = String(v); return LANG === "hi" ? (HI_DATA[s] || s) : s; }
/* re-label ECharts series once Hindi is active (reads live instances from DOM) */
function langCharts() {
  try {
    if (typeof echarts === "undefined") return;
    const map = { "Compliant": "अनुपालन", "Review": "समीक्षा", "Non-compliant": "अनुपालन-हीन", "Scans": "स्कैन", "Violations": "उल्लंघन", "Violation rate": "उल्लंघन दर", "Volume": "आयतन", "Officers": "अधिकारी", "Open cases": "खुले केस", "Challans unpaid": "अभुगतान चालान", "flagged": "चिह्नित", "violations": "उल्लंघन", "scans": "स्कैन", "flag count": "फ़्लैग संख्या", "Total": "कुल" };
    $$(".chart-box").forEach((el) => {
      const c = echarts.getInstanceByDom(el);
      if (!c) return;
      try {
        const op = c.getOption();
        if (!op || !op.series) return;
        op.series.forEach((s) => { if (s && s.name && map[s.name]) s.name = map[s.name]; });
        c.setOption({ series: op.series }, false);
      } catch (e) { /* ignore */ }
    });
  } catch (e) {}
}
function applyNavLang() {
  const NAV = { dashboard: "Dashboard", reports: "Reports", products: "Products", rules: "Rules", map: "Map View", team: "Team Management", accounts: "Accounts", settings: "Settings" };
  $$("#side-nav button").forEach((b) => {
    const label = NAV[b.dataset.view];
    const tw = b && b.lastChild && b.lastChild.nodeType === 3 ? b.lastChild : null;
    if (tw && label) tw.textContent = " " + t(label);
  });
  $$(".side-label").forEach((el, i) => { el.textContent = t(["Workspace", "Resources", "Administration"][i]); });
  $("#menu-toggle").setAttribute("aria-label", t("Menu"));
  const lo = $("#sup-logout");
  if (lo && lo.lastChild && lo.lastChild.nodeType === 3) lo.lastChild.textContent = " " + t("Sign out");
}

const HI_PATTERNS = [
  [/^(\d+) GPS-tagged scan/, (m) => LANG === "hi" ? `${m[1]} GPS-टैग स्कैन` : m[0]],
  [/^([\d,]+) scans? · violation rate:/, (m) => LANG === "hi" ? `${m[1]} स्कैन · उल्लंघन दर:` : m[0]],
  [/^([\d.]+)% violation rate \((\d+)\)/, (m) => LANG === "hi" ? `${m[1]}% उल्लंघन दर (${m[2]})` : m[0]],
  [/^Showing (\d+)[–-](\d+) of (\d+) officer/, (m) => LANG === "hi" ? `दिखा रहे हैं ${m[1]}–${m[2]} / ${m[3]}` : m[0]],
  [/^(\d+) more officer/, (m) => LANG === "hi" ? `+${m[1]} और अधिकारी` : m[0]],
  [/^(\d+) rules across (\d+) categories/, (m) => LANG === "hi" ? `${m[2]} श्रेणियों में ${m[1]} नियम` : m[0]],
];
function applyI18nDom(root) {
  if (LANG !== "hi" || !root) return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const hits = [];
  let n;
  while ((n = walker.nextNode())) {
    const raw = n.nodeValue;
    if (!raw || !raw.trim()) continue;
    const key = raw.trim();
    if (HI[key] && HI[key] !== key) hits.push([n, raw, HI[key]]);
    else for (const [re, fn] of HI_PATTERNS) { const m = key.match(re); if (m) { hits.push([n, raw, raw.replace(m[0], fn(m))]); break; } }
  }
  hits.forEach(([node, raw, rep]) => { node.nodeValue = /^\s/.test(raw) ? " " + rep : /\s$/.test(raw) ? rep + " " : rep; });
}

function applyLang() {
  document.documentElement.lang = LANG;
  applyNavLang();
  const el = $("#page-title");
  const tt = TITLES[state.view];
  if (el && tt) el.textContent = t(tt[0]);
  const sp = $("#page-sub");
  if (sp && tt) sp.textContent = tt[1] ? t(tt[1]) : "";
  navigate(state.view, state.selectedRun, { soft: true });
  setTimeout(langCharts, 1600);
}
function setLang(v) {
  LANG = v === "hi" ? "hi" : "en";
  try { localStorage.setItem(PREFS_KEY, JSON.stringify(LANG)); } catch (e) {}
  fetch("/api/auth/prefs", { method: "POST", headers: { "Content-Type": "application/json", ...authHeader() }, body: JSON.stringify({ lang: LANG }) }).catch(() => {});
  applyLang();
}

/* ================= SVG icon system (no emojis) ================= */
const ICON_PATHS = {
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/>',
  warn: '<path d="M10.3 3.9 1.9 18a2 2 0 0 0 1.7 3h16.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4M12 17v.01"/>',
  shield: '<path d="M12 2 4 5v6c0 5 3.4 8.7 8 10 4.6-1.3 8-5 8-10V5l-8-3Z"/><path d="m9 12 2 2 4-4"/>',
  box: '<path d="M21 8 12 3 3 8v8l9 5 9-5V8Z"/><path d="m3 8 9 5 9-5M12 13v8"/>',
  bulb: '<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-4 10.5c.6.6 1 1.3 1 2.1V16h6v-.4c0-.8.4-1.5 1-2.1A6 6 0 0 0 12 3Z"/>',
  clipboard: '<rect x="8" y="3" width="8" height="4" rx="1"/><path d="M9 5H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-3"/><path d="M8 12h8M8 16h5"/>',
  scale: '<path d="M12 3v18M7 21h10M5 7l-3 7a3.5 3.5 0 0 0 7 0L5 7Zm0 0h9"/><path d="m19 7-3 7a3.5 3.5 0 0 0 7 0l-3-7h-1Z"/>',
  tag: '<path d="M20.6 13.4 12 22l-8-8 8.6-8.6A2 2 0 0 1 12 5l8 8a2 2 0 0 1 .6.4Z"/><circle cx="16.5" cy="7.5" r="1.3"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="m3 13 9 5 9-5M3 18l9 5 9-5"/>',
  check: '<path d="m5 13 4 4L19 7"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  bell: '<path d="M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/>',
  rotate: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>',
  pencil: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
  doc: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>',
  pin: '<path d="M12 21s7-6 7-11a7 7 0 1 0-14 0c0 5 7 11 7 11Z"/><circle cx="12" cy="10" r="2.5"/>',
  user: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.9"/>',
  phone: '<path d="M5 4h4l2 5-2.5 1.5a12 12 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2Z"/>',
  upload: '<path d="M12 15V3m0 0L8 7m4-4 4 4"/><path d="M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/>',
  download: '<path d="M12 3v12m0 0 4-4m-4 4-4-4"/><path d="M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/>',
  funnel: '<path d="M3 5h18l-7 8v6l-4 2v-8L3 5Z"/>',
  target: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3.5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  refresh: '<path d="M3 12a9 9 0 0 1 15-6.7L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-15 6.7L3 16"/><path d="M3 21v-5h5"/>',
  arrowLeft: '<path d="M19 12H5m0 0 6-6m-6 6 6 6"/>',
  arrowRight: '<path d="M5 12h14m0 0-6-6m6 6-6 6"/>',
  trendUp: '<path d="M4 16 10 10l4 4 6-6m0 0h-5m5 0v5"/>',
  trendDown: '<path d="M4 8l6 6 4-4 6 6m0 0h-5m5 0v-5"/>',
  x: '<path d="m6 6 12 12M18 6 6 18"/>',
  gavel: '<path d="m14 5 5 5M9 6l3-3 6 6-3 3M9 6 4 11l3 3 5-5M6 12l6 6M4 20h9"/>',
  rupee: '<path d="M6 4h12M6 8h12M6 4c6 0 6 8 0 8h2l6 8"/>',
  map: '<path d="m9 4-6 2v14l6-2 6 2 6-2V4l-6 2-6-2Z"/><path d="M9 4v14M15 6v14"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8v.01"/>',
  flag: '<path d="M5 21V4m0 0 12 2-2.5 5L17 16l-12 2"/>',
  dot: '<circle cx="12" cy="12" r="4" fill="currentColor" stroke="none"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  calendar: '<rect x="3" y="4.5" width="18" height="17" rx="2.5"/><path d="M3 9.5h18M8 2.5v4M16 2.5v4"/>',
  building: '<path d="M4 21V5a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v16"/><path d="M15 9h4a1 1 0 0 1 1 1v11M8 8h3M8 12h3M8 16h3"/>',
};
function I(name, size) {
  const s = size || 16;
  return `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON_PATHS[name] || ""}</svg>`;
}


async function api(path, opts = {}) {
  // silent revalidate: never kick the user out on a background refresh blip
  const re = !opts.__revalidate;
  const res = await fetch(path, {
    ...opts,
    headers: { ...(opts.headers || {}), ...authHeader() },
  });
  if (res.status === 401 && re) {
    InspectionSession.signIn();
    throw new Error("Signed out — please sign in again.");
  }
  // 204 (silent revalidate hit nothing) -> caller falls back to cache
  if (res.status === 204) { const e = new Error("nochange"); e.nochange = true; throw e; }
  if (!res.ok) throw new Error("Request failed");
  return res.json();
}

/* ============ SWR cache: instant render from cache, silent revalidate ============ */
const _cache = new Map();
const TTL = 90 * 1000;
async function apiCached(path) {
  const ent = _cache.get(path);
  if (ent) {
    const age = Date.now() - ent.ts;
    if (age < 5000) return { data: ent.data, fresh: false };
    if (age < TTL) {
      (async () => {
        try {
          const r = await fetch(path, { headers: authHeader() });
          if (!r.ok || r.status === 204) return;
          const nd = await r.json();
          if (_cache.get(path) === ent && nd && !nd.error) _cache.set(path, { ts: Date.now(), data: nd });
        } catch (e) { /* keep stale */ }
      })();
      return { data: ent.data, fresh: false };
    }
  }
  const d = await api(path);
  if (d && !d.error) _cache.set(path, { ts: Date.now(), data: d });
  return { data: d, fresh: true };
}
function invalidate(prefix) {
  [..._cache.keys()].forEach((k) => { if (!prefix || k.indexOf(prefix) === 0) _cache.delete(k); });
}
function caseAct(runId, body) {
  return fetch(`/api/inspection/${encodeURIComponent(runId)}/followup`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeader() },
    body: JSON.stringify({ by_name: (state.sup && state.sup.name) || "", ...body }),
  }).then(async (res) => {
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.detail || "Action failed");
    invalidate("/api/dashboard/scans");
    invalidate("/api/dashboard/followups");
    invalidate("/api/officer/");
    invalidate("/api/officer/followups");
    invalidate("/api/officer/scans");
    return data;
  });
}

function markStale(path) { const e = _cache.get(path); if (e) e.ts = 0; }

/* ================= toasts + confirm dialog (no native popups) ================= */
function toastHost() {
  let host = $("#cs-toasts");
  if (!host) {
    host = document.createElement("div");
    host.id = "cs-toasts";
    host.className = "cs-toasts";
    document.body.appendChild(host);
  }
  return host;
}
function toast(message, kind = "info", ms = 3600) {
  const el = document.createElement("div");
  el.className = `cs-toast cs-toast-${kind}`;
  el.innerHTML = `<span class="cs-t-ic">${I(kind === "error" ? "warn" : kind === "success" ? "check" : "info", 15)}</span>
    <span class="cs-t-msg">${esc(message)}</span>
    <button class="cs-t-x" aria-label="Dismiss">${I("x", 13)}</button>
    <span class="cs-t-bar"><span class="cs-t-bar-fill" style="animation-duration:${ms}ms"></span></span>`;
  const host = toastHost();
  host.appendChild(el);
  requestAnimationFrame(() => el.classList.add("in"));
  let timer = setTimeout(dismiss, ms);
  function dismiss() {
    clearTimeout(timer);
    el.classList.remove("in"); el.classList.add("out");
    setTimeout(() => el.remove(), 260);
  }
  el.querySelector(".cs-t-x").addEventListener("click", dismiss);
  el.addEventListener("mouseenter", () => clearTimeout(timer));
  el.addEventListener("mouseleave", () => { timer = setTimeout(dismiss, 1200); });
  while (host.children.length > 4) host.removeChild(host.firstChild);
  return dismiss;
}
function confirmToast(message, opts = {}) {
  const { title = "Please confirm", okLabel = "Confirm", danger = false } = opts;
  return new Promise((resolve) => {
    let host = $("#cs-confirm");
    if (!host) {
      host = document.createElement("div");
      host.id = "cs-confirm";
      host.className = "cs-confirm";
      document.body.appendChild(host);
    }
    host.innerHTML = `
      <div class="cs-confirm-card">
        <div class="cs-confirm-head"><span class="cs-confirm-ic ${danger ? "danger" : ""}">${I(danger ? "warn" : "info", 18)}</span><b>${esc(title)}</b></div>
        <p>${esc(message)}</p>
        <div class="cs-confirm-actions">
          <button class="btn btn-outline btn-sm" data-c="no">Cancel</button>
          <button class="btn btn-sm ${danger ? "btn-danger-solid" : "btn-gradient"}" data-c="yes">${esc(okLabel)}</button>
        </div>
      </div>`;
    host.classList.add("in");
    const close = (v) => { host.classList.remove("in"); setTimeout(() => { host.innerHTML = ""; }, 220); resolve(v); };
    host.querySelector('[data-c="no"]').onclick = () => close(false);
    host.querySelector('[data-c="yes"]').onclick = () => close(true);
    host.onclick = (e) => { if (e.target === host) close(false); };
    const onKey = (e) => { if (e.key === "Escape") { close(false); document.removeEventListener("keydown", onKey); } };
    document.addEventListener("keydown", onKey);
  });
}

function fmtDate(iso) {
  try {
    const d = new Date(iso);
    // Single-line format (no comma) so the DATE column never wraps to 3 lines.
    const day = String(d.getDate()).padStart(2, "0");
    const mon = d.toLocaleString(undefined, { month: "short" });
    const hh = String(d.getHours()).padStart(2, "0");
    const mm = String(d.getMinutes()).padStart(2, "0");
    return `${day} ${mon} ${hh}:${mm}`;
  } catch (e) { return iso || "—"; }
}

function statusChip(status) {
  const label = t(status === "COMPLIANT" ? "Compliant" : status === "NON-COMPLIANT" ? "Non-Compliant" : "Review");
  return `<span class="status-chip ${esc(status)}"><span class="status-dot"></span>${label}</span>`;
}

/* ================= state ================= */
const state = {
  sup: null, // set from the landing-page session on boot
  view: "dashboard",
  scanQuery: "",
  selectedRun: null,
  navSeq: 0,          // drops stale overlapping renders
  lastScanTotal: -1,  // for the "new scans" pill
  mapPinsSig: "",     // skip Leaflet rebuild when pins unchanged
  mapDays: 30,        // map + zone analytics window
  rep: { status: "all", fu: "all", pri: "all" }, // detailed report filters
  repFiltersOpen: false,
  repPage: 1, repPer: 9, _repScans: [],
  dash: { days: 30, cities: [], categories: [], brands: [] },
  dashBrandsOpen: false,
  prodPage: 1, prodSearch: "", prodSort: "violations", prodViol: "all",
  prodBrand: "all", prodCat: "all", prodPer: 9,
  detTab: null, _detKey: "", caseUI: null, docKind: "notice",
  team: { q: "", cities: [], role: "all", status: "all", page: 1, per: 12, expanded: [], collapsed: [], filtersOpen: true, drawer: false, editing: null },
};

const TITLES = {
  dashboard: ["Supervisor dashboard"],
  reports: ["Reports", "Filter inspections by status, follow-up or priority."],
  details: ["Case File", "End-to-end follow-up and investigation tracking"],
  doc: ["Document", "Printable record — Print / Save as PDF"],
  report: ["Inspection Report", "Printable record — Print / Save as PDF"],
  products: ["Products"],
  rules: ["Rules", "PCR 2011 reference — what OCR verifies and what it cannot"],
  map: ["Map View", "Zones, heat overlays and follow-up density"],
  accounts: ["Accounts", "Manage sign-in access for your team."],
  team: ["Team Management", "Manage officers and groups across all cities"],
  settings: ["Settings", "Account settings"],
};

let _leafletMap = null;
let _leafletMarkers = null;
let _leafletHeat = null;
let _mapPins = [];
let _mapMode = "severity";

// Heat gradient + intensity per overlay mode. "severity" heats by verdict,
// every other key heats by a specific failing declaration (flag type).
function _heatSpec(pins, mode) {
  if (mode === "severity") {
    const pts = pins.filter((p) => p.status !== "COMPLIANT")
      .map((p) => [p.lat, p.lng, p.status === "NON-COMPLIANT" ? 1 : 0.55]);
    return { pts, gradient: { 0.2: "#22c55e", 0.5: "#eab308", 0.75: "#f97316", 1: "#ef4444" } };
  }
  const color = FLAG_COLORS[mode] || "#e35555";
  const pts = pins.filter((p) => (p.flags || []).includes(mode)).map((p) => [p.lat, p.lng, 1]);
  return { pts, gradient: { 0.3: "#ffffff", 0.6: color, 1: "#c62b2b" } };
}

function updateMapOverlays() {
  const map = _leafletMap;
  if (!map || typeof L === "undefined") return;
  const pins = _mapPins;
  if (_leafletHeat && map.hasLayer(_leafletHeat)) map.removeLayer(_leafletHeat);
  _leafletHeat = null;
  if (_mapMode !== "off" && L.heatLayer) {
    const spec = _heatSpec(pins, _mapMode);
    if (spec.pts.length) {
      _leafletHeat = L.heatLayer(spec.pts, {
        radius: 34, blur: 22, maxZoom: 11, max: 1.0, minOpacity: 0.28, gradient: spec.gradient,
      }).addTo(map);
    }
  }
  // Markers recolor to match the active overlay focus.
  if (_leafletMarkers) {
    _leafletMarkers.eachLayer((mk) => {
      const p = mk._csPin || {};
      const on = _mapMode === "off" ? true
        : _mapMode === "severity" ? true
          : (p.flags || []).includes(_mapMode);
      mk.setStyle({
        fillOpacity: on ? 0.95 : 0.22,
        opacity: on ? 1 : 0.4,
        radius: on ? 8 : 5,
      });
    });
  }
}

function renderRealMap(containerId, pins) {
  const el = document.getElementById(containerId);
  if (!el) return;
  _mapPins = pins || [];
  if (typeof L === "undefined") {
    el.innerHTML = `<div class="empty">Map library failed to load — check your connection. Showing ${pins.length} GPS scans below.</div>
      <div style="margin-top:10px;">${pins.map((p) => `<div class="det-kv"><span class="k">${esc(p.city)}</span><span class="v">${esc(p.product)} · ${p.lat.toFixed(3)}, ${p.lng.toFixed(3)} · ${esc(p.status)}</span></div>`).join("")}</div>`;
    return;
  }
  if (!pins.length) {
    el.innerHTML = `<div class="empty">No GPS-tagged scans yet. Scans with location appear here as pins.</div>`;
    el.style.height = "";
    return;
  }
  el.style.height = "440px";
  const centerLat = pins.reduce((s, p) => s + p.lat, 0) / pins.length;
  const centerLng = pins.reduce((s, p) => s + p.lng, 0) / pins.length;
  const map = L.map(containerId, { preferCanvas: true }).setView([centerLat, centerLng], 5);
  _leafletMap = map;
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    attribution: "&copy; OpenStreetMap contributors",
    maxZoom: 18,
  }).addTo(map);
  _leafletMarkers = L.layerGroup().addTo(map);
  const bounds = [];
  pins.forEach((p) => {
    const color = p.status === "NON-COMPLIANT" ? "#ef4444" : p.status === "REVIEW" ? "#eab308" : "#22c55e";
    const m = L.circleMarker([p.lat, p.lng], { radius: 8, fillColor: color, color: "#fff", weight: 2, fillOpacity: 0.95 });
    m._csPin = p;
    m.bindPopup(`<b>${esc(p.product)}</b><br>${esc(p.brand)}<br>${esc(p.city)} · ${esc(p.status)}<br>${esc(p.officer_name)} · ${esc(fmtDate(p.date))}<br><a href="#" onclick="event.preventDefault(); window._openDetails && window._openDetails('${esc(p.run_id)}')">View details</a>`);
    m.addTo(_leafletMarkers);
    bounds.push([p.lat, p.lng]);
  });
  if (bounds.length > 1) map.fitBounds(bounds, { padding: [24, 24] });
  updateMapOverlays();
  setTimeout(() => map.invalidateSize(), 100);
}

function destroyMap() {
  if (_leafletMap) { try { _leafletMap.remove(); } catch (e) { /* ignore */ } }
  _leafletMap = null;
  _leafletMarkers = null;
  _leafletHeat = null;
  _mapPins = [];
  state.mapPinsSig = "";
}

window._openDetails = (runId) => navigate("details", runId);

/* ================= views ================= */
let _charts = [];
function mountChart(id, option) {
  const el = document.getElementById(id);
  if (!el) return null;
  if (typeof echarts === "undefined") {
    el.innerHTML = `<div class="empty">${t("Chart unavailable. Open Reports to review inspections.")}</div>`;
    return null;
  }
  try {
    const c = echarts.init(el);
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) option.animation = false;
    c.setOption(option);
    _charts.push(c);
    return c;
  } catch {
    el.innerHTML = `<div class="empty">${t("Chart unavailable. Open Reports to review inspections.")}</div>`;
    return null;
  }
}
function disposeCharts() {
  _charts.forEach((c) => { try { c.dispose(); } catch (e) { /* ignore */ } });
  _charts = [];
}
async function navigate(view, param, opts = {}) {
  const seq = ++state.navSeq;
  const soft = !!opts.soft; // background refresh: keep scroll + focus
  state.view = view;
  disposeCharts();
  if (view !== "map") destroyMap();
  $$("#side-nav button").forEach(b => {
    const current = b.dataset.view === view;
    b.classList.toggle("active", current);
    if (current) b.setAttribute("aria-current", "page");
    else b.removeAttribute("aria-current");
  });
  const [title, sub] = TITLES[view] || [view, ""];
  $("#page-title").textContent = t(title);
  $("#page-sub").textContent = sub ? t(sub) : "";
  updateTools();
  renderRefreshPill(false);
  const el = $("#view");
  el.setAttribute("aria-busy", "true");
  $("#filters").disabled = true;
  $("#refresh-dashboard").setAttribute("aria-busy", "true");
  const savedY = soft ? (window.scrollY || 0) : 0;
  const activeTag = soft && document.activeElement ? document.activeElement.id : "";
  const WARM = {
    dashboard: [dashKpisUrl(), "/api/dashboard/scans?limit=500", "/api/dashboard/locations"],
    reports: [reportsQuery()],
    products: ["/api/dashboard/scans?limit=500"],
    team: ["/api/dashboard/officers"],
    map: ["/api/dashboard/map-pins", "/api/dashboard/map-analytics?days=" + state.mapDays, "/api/dashboard/officers"],
    settings: ["/api/health"],
  }[view] || (param || state.selectedRun ? [`/api/dashboard/scans/${param || state.selectedRun}`] : []);
  const warm = !opts.force && WARM.length > 0 && WARM.every((pth) => { const e = _cache.get(pth); return e && Date.now() - e.ts < 300000; });
  if (!soft) el.innerHTML = warm ? `<div class="loading-wrap loading-tiny"><div class="boot-orb"><span class="boot-orb-ring"></span><span class="boot-orb-core"></span></div></div>`
    : `<div class="loading-wrap"><div class="boot-orb"><span class="boot-orb-ring"></span><span class="boot-orb-core"></span></div><div class="boot-name">CompliScan</div><div class="boot-sub">Preparing your dashboard&hellip;</div></div>`;
  try {
    if (view === "dashboard") await vDashboard(el, seq);
    else if (view === "reports") await vReports(el, { keepSearchFocus: soft });
    else if (view === "details") await vDetails(el, param);
    else if (view === "report") await vReport(el, param || state.selectedRun);
    else if (view === "doc") await vDoc(el, param || state.selectedRun, state.docKind || "notice");
    else if (view === "products") await vProducts(el);
    else if (view === "rules") vRules(el);
    else if (view === "map") await vMap(el);
    else if (view === "team") await vTeam(el, seq);
    else if (view === "accounts" && state.isAdmin) await vAccounts(el, seq);
    else if (view === "settings") await vSettings(el);
  } catch (e) {
    if (seq !== state.navSeq) return; // a newer navigation won — drop this stale render
    el.innerHTML = `<div class="card"><div class="empty" role="alert">${t("Unable to load this view. Check your connection.")}</div>
      <button class="btn btn-outline" id="retry-view">${t("Try again")}</button></div>`;
    $("#retry-view").addEventListener("click", () => {
      invalidate("/api/dashboard/");
      navigate(view, param, { force: true });
    });
  } finally {
    if (seq !== state.navSeq) return;
    el.setAttribute("aria-busy", "false");
    $("#filters").disabled = false;
    $("#refresh-dashboard").setAttribute("aria-busy", "false");
    if (state.view === "map" && _leafletMap) setTimeout(() => _leafletMap.invalidateSize(), 120);
    if (!soft) { el.classList.remove("view-enter"); void el.offsetWidth; el.classList.add("view-enter"); }
    stagger(el);
    applyI18nDom(el);
  }
  if (soft && savedY) window.scrollTo(0, savedY);
  else if (!soft) window.scrollTo(0, 0);
  if (soft && activeTag) {
    const back = document.getElementById(activeTag);
    if (back) back.focus({ preventScroll: true });
  }
}

// "New scans available — Refresh" pill: shown by the lightweight poller,
// never auto-re-renders the page behind the user.
function renderRefreshPill(show) {
  let pill = $("#refresh-pill");
  if (show) {
    if (!pill) {
      pill = document.createElement("button");
      pill.id = "refresh-pill";
      pill.className = "refresh-pill";
      pill.textContent = t("New scans — Refresh");
      pill.addEventListener("click", () => {
        renderRefreshPill(false);
        invalidate("/api/dashboard/");
        navigate(state.view, state.selectedRun, { force: true });
      });
      const head = $(".page-head");
      if (head) head.appendChild(pill);
    }
    pill.style.display = "";
    pill.textContent = t("New scans — Refresh");
  } else if (pill) {
    pill.style.display = "none";
  }
}

/* ================= compliance dashboard data helpers ================= */
function productCategory(name) {
  const s = String(name || "").toLowerCase();
  if (/oil|vanaspati/.test(s)) return "Edible Oils";
  if (/milk|curd|butter|cheese|dairy|ghee|paneer/.test(s)) return "Dairy";
  if (/soap|detergent|shampoo|face wash|cosmetic|lotion|cream/.test(s)) return "Personal Care";
  if (/biscuit|chips|noodle|snack|namkeen|mixture/.test(s)) return "Snacks";
  if (/tea|coffee|drink|beverage|water|juice|cola/.test(s)) return "Beverages";
  if (/atta|flour|rice|sugar|salt|dal|pulses|poha|sooji|rava|cereal|wheat|soya/.test(s)) return "Staples";
  if (/paint|cement/.test(s)) return "Hardware";
  if (/garment|apparel|clothing|saree|shirt|reliance clothing/.test(s)) return "Apparel";
  return "Other";
}
const VIOL_CAT_OF = { net_quantity: "Net Quantity", readability: "Packaging Integrity", "photo-quality": "Packaging Integrity" };
const RULE_REFS = {
  manufacturer: "Rule 6(1)(a)", address: "Rule 6(1)(a) · Rule 10", product_name: "Rule 6(1)(b)",
  net_quantity: "Rule 6(1)(c) · Rules 11–13", mrp: "Rule 6(1)(e) · MRP conflict", date: "Rule 6(1)(d)",
  consumer_care: "Rule 6(2)", readability: "Rule 7 · Rule 9", "photo-quality": "Rule 7",
};
function ruleRefOf(id) { return RULE_REFS[id] || ""; }
const VIOL_COLORS = { "Labeling / Claims": "#a55152", "Net Quantity": "#386a95", "Packaging Integrity": "#337a66" };
// Per-declaration overlay colours + short labels (map heat toggle).
const FLAG_LABELS = {
  manufacturer: "Manufacturer", address: "Address", product_name: "Product Name",
  net_quantity: "Net Quantity", mrp: "MRP", date: "Date", consumer_care: "Consumer Care",
  readability: "Readability",
};
const FLAG_COLORS = {
  manufacturer: "#7c5cff", address: "#0ea5e9", product_name: "#14b8a6",
  net_quantity: "#2f8bf0", mrp: "#e35555", date: "#f59e0b", consumer_care: "#34a463",
  readability: "#93670a",
};
function violCatOf(checkId) { return VIOL_CAT_OF[checkId] || "Labeling / Claims"; }
function dashFilteredScans(scans) {
  const f = state.dash;
  const today = new Date();
  const end = today.setUTCHours(24, 0, 0, 0);
  const cutoff = end - f.days * 864e5;
  return (scans || []).filter((s) => {
    const timestamp = Date.parse(s.date);
    if (!Number.isFinite(timestamp) || timestamp < cutoff || timestamp >= end) return false;
    if (f.cities.length && !f.cities.includes(s.city)) return false;
    if (f.brands.length && !f.brands.includes(s.brand)) return false;
    if (f.categories.length && !f.categories.includes(productCategory(s.product))) return false;
    return true;
  });
}
function dashKpisUrl() {
  const f = state.dash;
  const p = new URLSearchParams({
    days: String(f.days),
    cities: f.cities.length ? f.cities.join(",") : "all",
    brands: f.brands.length ? f.brands.join(",") : "all",
    categories: f.categories.length ? f.categories.join(",") : "all",
  });
  return `/api/dashboard/kpis?${p.toString()}`;
}

/* ================= custom dropdowns (native-select replacement) ================= */
let _dropCloserWired = false;
function wireDropCloser() {
  if (_dropCloserWired) return;
  _dropCloserWired = true;
  document.addEventListener("click", (e) => {
    if (e.target && e.target.closest && e.target.closest(".cdrop")) return;
    closeAllDrops(null);
  });
}
// Multi-select: everything checked = all; changes apply once when the panel closes.
function mountMultiDrop(host, { values, options, allLabel, prefix, onApply }) {
  if (!host) return;
  wireDropCloser();
  const start = [...(values || [])];
  host.classList.add("cdrop");
  host.innerHTML = `
    <button type="button" class="cdrop-btn"><span>${esc(allLabel)}</span><span class="cdrop-chev">▾</span></button>
    <div class="cdrop-panel">
      <label class="cdrop-opt all"><input type="checkbox" data-all="1"> ${esc(allLabel)}</label>
      ${options.map((t) => `<label class="cdrop-opt"><input type="checkbox" data-val="${esc(t)}"> <span>${esc(t)}</span></label>`).join("")}
    </div>`;
  const btn = host.querySelector(".cdrop-btn");
  const panel = host.querySelector(".cdrop-panel");
  const boxes = () => [...host.querySelectorAll("[data-val]")];
  const cur = () => boxes().filter((b) => b.checked).map((b) => b.dataset.val);
  const paint = () => {
    const sel = start.length ? start : [];
    host.querySelector("[data-all]").checked = !sel.length;
    boxes().forEach((b) => { b.checked = !sel.length || sel.includes(b.dataset.val); });
    btn.querySelector("span").textContent = sel.length ? `${prefix} · ${sel.length} selected` : allLabel;
    host.dataset.value = sel.join(",");
  };
  paint();
  host._syncStart = (v) => { start.length = 0; start.push(...v); paint(); };
  const norm = (list) => (list.length >= boxes().length ? [] : list);
  host._onClose = () => {
    const now = norm(cur());
    const changed = now.length !== start.length || now.some((v) => !start.includes(v));
    host._syncStart(now);
    if (changed) onApply([...now]);
  };
  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    if (host.classList.contains("open")) { closeAllDrops(null); return; }
    closeAllDrops(host);
    host.classList.add("open");
    const apply = () => {
      const now = norm(cur());
      const changed = now.length !== start.length || now.some((v) => !start.includes(v));
      host._syncStart(now);
      if (changed) onApply([...now]);
    };
    host._onClose = apply;
  });
  host.querySelector("[data-all]").addEventListener("change", (e) => {
    if (e.target.checked) boxes().forEach((b) => { b.checked = true; });
  });
  boxes().forEach((b) => b.addEventListener("change", () => {
    if (!b.checked) host.querySelector("[data-all]").checked = false;
    else if (boxes().every((x) => x.checked)) host.querySelector("[data-all]").checked = true;
  }));
}
// Single-select: picks apply immediately.
function mountSingleDrop(host, { value, options, onPick }) {
  if (!host) return;
  wireDropCloser();
  host.classList.add("cdrop");
  const labelOf = (v) => (options.find((o) => String(o.value) === String(v)) || {}).label || v;
  host.dataset.value = value;
  host.innerHTML = `
    <button type="button" class="cdrop-btn"><span>${esc(labelOf(value))}</span><span class="cdrop-chev">▾</span></button>
    <div class="cdrop-panel">
      ${options.map((o) => `<button type="button" class="cdrop-opt${String(o.value) === String(value) ? " sel" : ""}" data-val="${esc(String(o.value))}"><span>${esc(o.label)}</span><span class="tick">${I("check", 13)}</span></button>`).join("")}
    </div>`;
  const btn = host.querySelector(".cdrop-btn");
  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    if (host.classList.contains("open")) { closeAllDrops(null); return; }
    closeAllDrops(host);
    host.classList.add("open");
  });
  host.querySelectorAll(".cdrop-opt").forEach((o) => o.addEventListener("click", () => {
    host.dataset.value = o.dataset.val;
    closeAllDrops(null);
    onPick(o.dataset.val);
  }));
}
function closeAllDrops(except) {
  $$(".cdrop.open").forEach((d) => {
    if (d === except) return;
    d.classList.remove("open");
    const cb = d._onClose;
    d._onClose = null;
    if (cb) { try { cb(); } catch (e) { /* ignore */ } }
  });
}
function scanViolCats(s) {
  const out = [];
  const comp = (s.result || {}).compliance || {};
  (comp.checks || []).forEach((c) => { if (c.status === "FAIL") out.push(violCatOf(c.id)); });
  (comp.conflicts || []).forEach(() => out.push("Labeling / Claims"));
  return out;
}
const dashGroups = { cities: "Cities", categories: "Categories", brands: "Brands" };
const filterKeys = Object.keys(dashGroups);
const dashboardPeriods = [7, 14, 30, 60];
let choices = {};

function updateTools() {
  const tools = $("#dash-tools");
  tools.hidden = state.view !== "dashboard";
  if (tools.hidden) return;
  $("#page-sub").textContent = new Date().toLocaleDateString(LANG === "hi" ? "hi-IN" : "en-IN",
    { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const period = $("#period");
  period.setAttribute("aria-label", t("Inspection period"));
  period.innerHTML = dashboardPeriods.map(days =>
    `<option value="${days}">${LANG === "hi" ? `पिछले ${days} दिन` : `Last ${days} days`}</option>`).join("");
  period.value = String(state.dash.days);
  const count = filterKeys.reduce((sum, key) => sum + state.dash[key].length, 0);
  $("#filters").innerHTML = I("funnel", 17) + t("Filters") + (count ? ` (${count})` : "");
  $("#refresh-dashboard").innerHTML = I("refresh", 17) + `<span>${t("Refresh")}</span>`;
  $("#refresh-dashboard").setAttribute("aria-label", t("Refresh"));
}

function dashboardEvents() {
  const dialog = $("#dash-dialog");
  $("#period").addEventListener("change", event => {
    state.dash.days = Number(event.target.value);
    navigate("dashboard");
  });
  $("#refresh-dashboard").addEventListener("click", () => {
    if ($("#refresh-dashboard").getAttribute("aria-busy") === "true") return;
    invalidate("/api/dashboard/");
    navigate("dashboard", null, { force: true });
  });
  $("#filters").addEventListener("click", () => {
    $("#filter-title").textContent = t("Filter inspections");
    $("#close-filter").innerHTML = I("x", 20);
    $("#close-filter").setAttribute("aria-label", t("Close"));
    $("#reset-filters").textContent = t("Clear filters");
    $("#apply-filters").textContent = t("Apply filters");
    $("#dash-options").innerHTML = filterKeys.map(key => {
      const selected = state.dash[key];
      const options = [...new Set([...(choices[key] || []), ...selected])].filter(Boolean).sort();
      if (!options.length) return "";
      return `<fieldset><legend>${t(dashGroups[key])}</legend>
        ${options.map(value => `<label><input type="checkbox" name="${key}" value="${esc(value)}"
          ${selected.includes(value) ? "checked" : ""}>${esc(dval(value))}</label>`).join("")}</fieldset>`;
    }).join("") || `<p>${t("Filter options appear after the first inspection.")}</p>`;
    dialog.returnValue = "";
    dialog.showModal();
  });
  dialog.addEventListener("close", () => {
    if (!["apply", "reset"].includes(dialog.returnValue)) return;
    const form = new FormData(dialog.querySelector("form"));
    for (const key of filterKeys) state.dash[key] = dialog.returnValue === "apply" ? form.getAll(key) : [];
    navigate("dashboard");
  });
}

function openReports(status = "all", fu = "all", query = "") {
  state.scanQuery = query;
  state.rep = { status, fu, pri: "all" };
  state.repFiltersOpen = false;
  navigate("reports");
}

function summaryMetric(icon, label, value, change, unit = "%") {
  const diff = change == null ? "" : `<small>${change > 0 ? "+" : ""}${change}${unit} ${t("vs prior period")}</small>`;
  return `<div class="metric">
    <dt>${I(icon, 19)}${t(label)}</dt>
    <dd>${value}${diff}</dd>
  </div>`;
}

// Use the same day boundary as the daily chart, including near local midnight.
const overviewDate = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "UTC",
});

function recentScans(scans, filtered, total) {
  if (!scans.length) {
    const heading = total ? "No matching scans in the latest 500" : filtered ? "No matching inspections" : "No inspections in this period";
    return `<div class="sup-empty">
      ${I("clipboard", 36)}
      <strong>${t(heading)}</strong>
      <p>${t(filtered ? "Clear the filters or choose another time period." : "Scans from your officers will appear here.")}</p>
      ${filtered ? `<button class="link-btn" id="clear-dash">${t("Clear filters")}</button>` : ""}
    </div>`;
  }
  return scans.slice(0, 4).map(scan => `<button class="latest-row" data-run="${esc(scan.run_id)}">
    <span class="shortcut-icon">${I("box", 20)}</span>
    <span class="latest-info"><strong>${esc(scan.product || t("Unnamed product"))}</strong>
    <small>${[scan.officer_name, overviewDate.format(new Date(scan.date)) + " UTC"].filter(Boolean).map(esc).join(" · ")}</small></span>
    ${statusChip(scan.status)}${I("arrowRight")}
  </button>`).join("");
}

// Use the complete filtered daily series. The separate inspection list is capped at 500.
function renderDailyActivity(host, series, onDate) {
  const { dates, labels, scans, violations } = series || {};
  if (!Array.isArray(labels) || !labels.length || !labels.every(label => typeof label === "string") ||
      ![scans, violations].every(values => Array.isArray(values) && values.length === labels.length &&
        values.every(n => Number.isSafeInteger(n) && n >= 0))) {
    host.hidden = true;
    return;
  }
  host.innerHTML = `
    <div class="daily-heading">
      <h3>${t("Daily activity")}</h3>
      <div role="group" aria-label="${t("Daily activity")}">
        <button type="button" aria-pressed="true">${t("Scans")}</button>
        <button type="button" aria-pressed="false">${t("Flagged")}</button>
      </div>
    </div>
    <div class="daily-bars" role="group" aria-label="${t("Daily activity")}"></div>
    <span class="daily-empty" role="status"></span>
    <output></output>`;
  const chooser = $$(".daily-heading button", host);
  const track = $(".daily-bars", host);
  const empty = $(".daily-empty", host);
  const output = $("output", host);
  const describe = i => `${labels[i]} UTC · ${t("Scans")} ${scans[i]} · ${t("Flagged")} ${violations[i]}`;
  const canFilter = Array.isArray(dates) && dates.length === labels.length &&
    dates.every(date => /^\d{4}-\d{2}-\d{2}$/.test(date));
  let selected = -1;
  let cursor = labels.length - 1;
  let values = scans;
  const days = labels.map((label, i) => {
    const button = document.createElement("button");
    button.type = "button";
    button.setAttribute("aria-label", describe(i));
    const bar = document.createElement("span");
    bar.setAttribute("aria-hidden", "true");
    button.append(bar, document.createTextNode(label.split(" ")[0]));
    if (canFilter) {
      button.title = t("Filter recent inspections by date");
      button.setAttribute("aria-controls", "recent-by-date");
      button.setAttribute("aria-pressed", "false");
    }
    button.addEventListener("click", () => {
      move(i);
      if (canFilter) filterDay(selected === i ? -1 : i);
    });
    button.addEventListener("focus", () => move(i));
    button.addEventListener("pointerenter", () => preview(i));
    button.addEventListener("keydown", event => {
      const target = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: labels.length - 1 }[event.key];
      if (target === undefined) return;
      event.preventDefault();
      days[target]?.focus();
    });
    return button;
  });
  track.replaceChildren(...days);
  track.addEventListener("pointerleave", () => preview(cursor));
  function preview(index) {
    days.forEach((button, i) => button.toggleAttribute("data-current", i === index));
    output.textContent = describe(index);
  }
  function move(index) {
    days[cursor].tabIndex = -1;
    cursor = index;
    days[index].tabIndex = 0;
    preview(index);
  }
  function filterDay(index) {
    selected = index;
    days.forEach((button, i) => button.setAttribute("aria-pressed", String(i === index)));
    onDate(dates[index], labels[index], values[index], values === violations);
  }
  if (canFilter) {
    $("#clear-date").onclick = () => {
      filterDay(-1);
      days[cursor].focus();
    };
  }
  function plot(seriesValues) {
    values = seriesValues;
    const max = Math.max(...values);
    empty.textContent = max ? "" : t(values === scans ? "No inspections in this period" : "No flags in this period");
    chooser.forEach((button, i) => button.setAttribute("aria-pressed", String(i === (values === scans ? 0 : 1))));
    days.forEach((button, i) => {
      button.firstChild.style.height = max ? (values[i] / max * 100) + "%" : "0%";
      button.firstChild.dataset.value = values[i] || "";
    });
    if (selected !== -1) filterDay(selected);
  }
  chooser[0].onclick = () => plot(scans);
  chooser[1].onclick = () => plot(violations);
  plot(scans);
  days.forEach(button => { button.tabIndex = -1; });
  move(cursor);
  track.scrollLeft = track.scrollWidth;
}

async function vDashboard(el, seq) {
  const f = state.dash;
  const [kR, aR, lR] = await Promise.all([
    apiCached(dashKpisUrl()), apiCached("/api/dashboard/scans?limit=500"), apiCached("/api/dashboard/locations"),
  ]);
  if (seq !== state.navSeq) return;
  const kpis = kR.data, all = aR.data, locs = lR.data;
  const c = kpis.current, delta = kpis.delta;
  const scans = dashFilteredScans(all.scans);
  const filtered = filterKeys.some(key => f[key].length);
  choices = {
    cities: [...(locs.locations || []).map(l => l.city), ...all.scans.map(s => s.city)],
    brands: all.scans.map(s => s.brand),
    categories: all.scans.map(s => productCategory(s.product)),
  };

  el.innerHTML = `
    <section class="overview">
      <div class="daily-summary">
        <h2>${t("Inspection overview")}</h2>
        <dl>
          ${summaryMetric("box", "Total scans", c.total.toLocaleString(), delta.total)}
          ${summaryMetric("flag", "Flagged", c.violations.toLocaleString(), delta.violations)}
          ${summaryMetric("shield", "Compliance rate", c.total ? c.rate + "%" : "—", delta.rate, t(" pp"))}
          ${summaryMetric("layers", "Brands", c.brands, delta.brands)}
        </dl>
      </div>
      <div id="daily-activity"></div>
    </section>
    ${all.scans.length >= 500 ? `<p class="cap-note">${t("Details and filters use the latest 500 inspections. Totals cover the selected period.")}</p>` : ""}
    <div class="review-grid">
      <section class="card latest">
        <div class="split-head"><h2>${t("Recent inspections")}</h2>
          <button class="link-btn" id="all-reports">${t("All reports")} ${I("arrowRight", 16)}</button>
        </div>
        <div class="day-filter" hidden><strong></strong><button type="button" id="clear-date">${t("Clear date")} ${I("x", 14)}</button></div>
        <div id="recent-by-date" aria-live="polite">${recentScans(scans, filtered, c.total)}</div>
      </section>
      <section class="card quick">
        <h2>${t("Quick access")}</h2>
        <button id="open-cases"><span class="shortcut-icon">${I("clock", 20)}</span>${t("Open follow-ups")}${I("arrowRight", 17)}</button>
        <button id="flagged-reports"><span class="shortcut-icon">${I("flag", 20)}</span>${t("Flagged reports")}${I("arrowRight", 17)}</button>
        <button id="manage-team"><span class="shortcut-icon">${I("user", 20)}</span>${t("Manage team")}${I("arrowRight", 17)}</button>
      </section>
    </div>
    ${scans.length ? analyticsMarkup() : ""}`;

  const list = $("#recent-by-date", el);
  const dayFilter = $(".day-filter", el);
  renderDailyActivity($("#daily-activity", el), kpis.series, (date, label, count, flaggedOnly) => {
    dayFilter.hidden = !date;
    if (!date) {
      list.innerHTML = recentScans(scans, filtered, c.total);
      return;
    }
    $("strong", dayFilter).textContent = `${label} UTC · ${t(flaggedOnly ? "Flagged" : "Scans")} ${count}`;
    const matching = scans.filter(scan => scan.date.slice(0, 10) === date &&
      (!flaggedOnly || scan.status === "NON-COMPLIANT"));
    list.innerHTML = count || matching.length ? recentScans(matching, false, count)
      : `<div class="sup-empty"><strong>${t(flaggedOnly ? "No flags on this date" : "No inspections on this date")}</strong><p>${t("Choose another day on the chart.")}</p></div>`;
  });
  list.addEventListener("click", event => {
    if (event.target.closest("#clear-dash")) {
      for (const key of filterKeys) f[key] = [];
      navigate("dashboard");
    }
    const row = event.target.closest(".latest-row");
    if (row) {
      state.selectedRun = row.dataset.run;
      navigate("details", state.selectedRun);
    }
  });
  $("#all-reports", el).addEventListener("click", () => openReports());
  $("#open-cases", el).addEventListener("click", () => openReports("all", "open"));
  $("#flagged-reports", el).addEventListener("click", () => openReports("NON-COMPLIANT"));
  $("#manage-team", el).addEventListener("click", () => navigate("team"));
  if (!scans.length) return;
  paintBrandChart(el, scans);
  const grouped = scans.map(scan => scan.brand ? scan : { ...scan, brand: t("Unspecified") });
  paintDonut(el, grouped);
  paintViolCats(el, scans);
  paintInsights(el, grouped, kpis);
  paintHistory(el, grouped, f.days);
  $("#ins-report", el).addEventListener("click", () => openReports("NON-COMPLIANT"));
}


function analyticsMarkup() {
  return `
    <div class="card">
      <h2>${t("Inspections by brand")}</h2>
      <p class="sub">${LANG === "hi" ? "संबंधित रिपोर्ट देखने के लिए ब्रांड चुनें।" : "Select a brand to open its reports."}</p>
      <div id="ch-brand"></div>
    </div>
    <div class="dash-grid-3">
      <div class="card">
        <h2>Share of flags by brand</h2>
        <p class="sub">Distribution of flagged inspections</p>
        <div class="chart-box sm" id="ch-donut"></div>
        <div id="donut-legend"></div>
        <div id="donut-insight"></div>
      </div>
      <div class="card">
        <h2>Top Violation Categories</h2>
        <p class="sub">Share of total violations</p>
        <div id="viol-cats"></div>
      </div>
      <div class="card">
        <div class="split-head"><div><h2><span class="h-ic">${I("bulb", 16)}</span> Key Insights</h2></div><button class="link-btn" id="ins-report">View report ${I("arrowRight", 13)}</button></div>
        <ul class="insight-list" id="insights-list"></ul>
      </div>
    </div>
    <div class="dash-grid-2">
      <div class="card attention-card">
        <div class="split-head"><div><h2><span class="h-ic">${I("warn", 16)}</span> Immediate Attention</h2></div><span class="count-badge" id="attention-count"></span></div>
        <div id="attention-list"></div>
      </div>
      <div class="card">
        <div class="split-head"><div><h2><span class="h-ic">${I("clipboard", 16)}</span> Recommended Actions</h2></div></div>
        <div id="actions-list"></div>
      </div>
    </div>
    <div class="card">
      <h2>Compliance History Tracker</h2>
      <p class="sub">Scans, compliant and non-compliant outcomes over time · drag the slider to zoom</p>
      <div class="legend"><span><i style="background:#386a95"></i>Scans</span><span><i style="background:#337a66"></i>Compliant</span><span><i style="background:#a55152"></i>Non-compliant</span></div>
      <div class="chart-box wide" id="ch-history"></div>
    </div>`;

}

function dailyBuckets(scans, days) {
  const out = { scans: [], viol: [], comp: [], rate: [], brands: [], labels: [] };
  const today = new Date(); today.setUTCHours(0, 0, 0, 0);
  const mon = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  for (let i = days - 1; i >= 0; i--) {
    const d0 = new Date(today.getTime() - i * 864e5), d1 = new Date(d0.getTime() + 864e5);
    const day = (scans || []).filter((s) => { const t = new Date(s.date).getTime(); return t >= d0.getTime() && t < d1.getTime(); });
    const comp = day.filter((s) => s.status === "COMPLIANT").length;
    const viol = day.filter((s) => s.status === "NON-COMPLIANT").length;
    out.scans.push(day.length);
    out.viol.push(viol);
    out.comp.push(comp);
    out.rate.push(day.length ? Math.round(100 * comp / day.length) : 0);
    out.brands.push(new Set(day.map((s) => s.brand)).size);
    out.labels.push(`${d0.getUTCDate()} ${mon[d0.getUTCMonth()]}`);
  }
  return out;
}

function paintHistory(el, scans, days) {
  const host = $("#ch-history", el);
  if (!host) return;
  const daily = dailyBuckets(scans, days);
  if (!daily.scans.some((v) => v > 0)) { host.innerHTML = `<div class="empty">No scans in this filter.</div>`; return; }
  mountChart("ch-history", {
    grid: { left: 44, right: 16, top: 32, bottom: 62 },
    tooltip: { trigger: "axis" },
    legend: { top: 0, textStyle: { fontSize: 11 } },
    xAxis: { type: "category", data: daily.labels, axisLabel: { fontSize: 10 } },
    yAxis: { type: "value", splitLine: { lineStyle: { color: "#eef1f5" } } },
    dataZoom: [{ type: "slider", bottom: 8, height: 22 }, { type: "inside" }],
    series: [
      { name: "Scans", type: "line", data: daily.scans, smooth: true, symbol: "none",
        lineStyle: { width: 2.5, color: "#386a95" }, areaStyle: { color: "#386a95", opacity: 0.08 } },
      { name: "Compliant", type: "line", data: daily.comp, smooth: true, symbol: "none",
        lineStyle: { width: 2, color: "#337a66" } },
      { name: "Non-compliant", type: "line", data: daily.viol, smooth: true, symbol: "none",
        lineStyle: { width: 2, color: "#a55152" } },
    ],
    animation: false,
  });
}

function paintBrandChart(el, scans) {
  const byBrand = Object.create(null);
  scans.forEach((s) => {
    const brand = (s.brand || "").trim();
    const row = byBrand[brand] ||= { brand, scans: 0, viol: 0 };
    row.scans += 1;
    if (s.status === "NON-COMPLIANT") row.viol += 1;
  });
  const rows = Object.values(byBrand).sort((a, b) => b.scans - a.scans);
  const host = $("#ch-brand", el);
  if (!rows.length) { host.innerHTML = `<div class="empty">No scans in this filter.</div>`; return; }
  // Both counts use one scale. Keep the precise figures available without hover.
  const peak = rows[0].scans;
  host.innerHTML = rows.map(row => `
    <button type="button" class="brand-bar" ${row.brand ? "" : "disabled"}>
      <strong>${esc(row.brand || t("Unspecified"))}</strong>
      <span class="brand-track" aria-hidden="true">
        <span style="width:${row.scans / peak * 100}%"></span>
        <span style="width:${row.viol / peak * 100}%"></span>
      </span>
      <span>${t("Scans")} <b>${row.scans}</b></span>
      <span>${t("Flagged")} <b>${row.viol}</b></span>
      ${row.brand ? I("arrowRight", 16) : ""}
    </button>`).join("");
  $$(".brand-bar", host).forEach((button, index) => {
    button.onclick = () => {
      openReports("all", "all", rows[index].brand);
    };
  });
}

function paintDonut(el, scans) {
  const byBrand = Object.create(null);
  scans.forEach((s) => {
    if (s.status !== "NON-COMPLIANT") return;
    byBrand[s.brand] = (byBrand[s.brand] || 0) + 1;
  });
  const totalV = Object.values(byBrand).reduce((a, b) => a + b, 0);
  const overall = scans.length ? (100 * totalV / scans.length) : 0;
  const host = $("#ch-donut", el);
  const leg = $("#donut-legend", el);
  const ins = $("#donut-insight", el);
  if (!totalV) {
    host.innerHTML = `<div class="empty">No violations in this filter.</div>`;
    leg.innerHTML = ""; ins.innerHTML = "";
    return;
  }
  const palette = ["#335c80", "#529187", "#ad6c57", "#7b7396", "#bf984e", "#78899b"];
  const sorted = Object.entries(byBrand).sort((a, b) => b[1] - a[1]);
  const entries = sorted.slice(0, 5);
  if (sorted.length > 5) entries.push([t("Other brands"), sorted.slice(5).reduce((sum, [, n]) => sum + n, 0)]);
  mountChart("ch-donut", {
    tooltip: { trigger: "item", formatter: "{b}: {c} ({d}%)" },
    series: [{ type: "pie", radius: ["62%", "82%"],
      label: { show: true, position: "center", formatter: `${overall.toFixed(1)}%\nOverall Violation\nRate`,
        fontSize: 13, fontWeight: 800, color: "#15212f", lineHeight: 18 },
      data: entries.map(([b, v], i) => ({ name: b, value: v, itemStyle: { color: palette[i % palette.length] } })),
    }],
    animation: false,
  });
  leg.innerHTML = entries.map(([b, v], i) =>
    `<div class="donut-row"><span class="dot" style="background:${palette[i % palette.length]}"></span>
     <span class="donut-brand">${esc(b.length > 16 ? b.slice(0, 15) + "…" : b)}</span>
     <span class="donut-pct">${(100 * v / totalV).toFixed(1)}%</span></div>`).join("");
  ins.innerHTML = `<div class="callout"><b>${esc(entries[0][0])}</b> · ${entries[0][1]} / ${totalV} ${t("Flagged")}</div>`;
}

function paintViolCats(el, scans) {
  const counts = {};
  scans.forEach((s) => scanViolCats(s).forEach((c) => { counts[c] = (counts[c] || 0) + 1; }));
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const host = $("#viol-cats", el);
  if (!total) { host.innerHTML = `<div class="empty">No violations in this filter.</div>`; return; }
  host.innerHTML = Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([cat, n]) => {
    const pct = (100 * n / total).toFixed(1);
    const color = VIOL_COLORS[cat] || "#7c5cff";
    return `<div class="vcat-row">
      <span class="vcat-ic" style="background:${color}18;color:${color}">${cat === "Net Quantity" ? I("scale") : cat === "Packaging Integrity" ? I("box") : I("tag")}</span>
      <div class="vcat-main"><div class="vcat-top"><span>${esc(cat)}</span><b>${n}</b><span class="vcat-pct">${pct}%</span></div>
      <div class="vcat-track"><div class="vcat-fill" style="width:${pct}%;background:${color}"></div></div></div>
    </div>`;
  }).join("");
}

function productRows(scans) {
  const map = {};
  scans.forEach((s) => {
    const k = JSON.stringify([s.product, s.brand, s.flavour || null]);
    map[k] = map[k] || { product: s.product || t("Unnamed product"), brand: s.brand || "—", flavour: s.flavour,
      scans: 0, viol: 0, last: "", lastRun: "", cats: new Set(), reports: [] };
    const r = map[k];
    r.scans += 1;
    if (s.status === "NON-COMPLIANT") r.viol += 1;
    if (!r.last || s.date > r.last) {
      r.last = s.date; r.lastRun = s.run_id;
      r.status = s.status;
    }
    scanViolCats(s).forEach((c) => r.cats.add(c));
    r.reports.push({ run_id: s.run_id, date: s.date, status: s.status, city: s.city, officer_name: s.officer_name });
  });
  return Object.values(map).map((rr) => {
    rr.reports.sort((a, b) => (b.date > a.date ? 1 : -1));
    const displayName = [rr.product, rr.flavour].filter(Boolean).join(" · ");
    return { ...rr, displayName, category: productCategory(rr.product),
      rate: rr.scans ? 100 * rr.viol / rr.scans : 0, cats: [...rr.cats] };
  });
}

function rateBadge(rate) {
  const cls = rate >= 10 ? "bad" : rate >= 4 ? "warn" : "ok";
  return `<span class="rate-badge ${cls}">${rate.toFixed(1)}%</span>`;
}
function prodStatusChip(status) {
  if (status === "NON-COMPLIANT") return `<span class="status-chip sm NON-COMPLIANT"><span class="status-dot"></span>Flagged</span>`;
  if (status === "REVIEW") return `<span class="status-chip sm REVIEW"><span class="status-dot"></span>At Risk</span>`;
  return `<span class="status-chip sm COMPLIANT"><span class="status-dot"></span>Compliant</span>`;
}

function paintProducts(el, scans) {
  const q = state.prodSearch.trim().toLowerCase();
  let rows = productRows(scans).filter((r) => {
    if (state.prodBrand !== "all" && r.brand !== state.prodBrand) return false;
    if (state.prodCat !== "all" && r.category !== state.prodCat) return false;
    if (state.prodViol !== "all" && !r.cats.includes(state.prodViol)) return false;
    if (q && !`${r.displayName} ${r.brand}`.toLowerCase().includes(q)) return false;
    return true;
  });
  const sorters = {
    violations: (a, b) => b.viol - a.viol || b.scans - a.scans,
    rate: (a, b) => b.rate - a.rate,
    scans: (a, b) => b.scans - a.scans,
    recent: (a, b) => (b.last > a.last ? 1 : -1),
  };
  rows.sort(sorters[state.prodSort] || sorters.violations);
  state._prodRows = rows;
  // Rows per page fills the viewport — computed once per view from table position.
  const per = state.prodPer || 9;
  const pages = Math.max(1, Math.ceil(rows.length / per));
  state.prodPage = Math.min(Math.max(1, state.prodPage), pages);
  const start = (state.prodPage - 1) * per;
  const slice = rows.slice(start, start + per);
  $("#prod-tbody", el).innerHTML = slice.map((r, i) => `<tr class="tr-anim">
      <td class="muted">${start + i + 1}</td>
      <td><div class="prod-cell"><div><b title="${esc(r.product)}">${esc(r.product.length > 26 ? r.product.slice(0, 25) + "..." : r.product)}</b>
        <div class="small">${esc(r.flavour)}</div></div></div></td>
      <td>${esc(r.brand.length > 18 ? r.brand.slice(0, 17) + "..." : r.brand)}</td>
      <td>${esc(r.category)}</td>
      <td><b>${r.scans}</b></td><td><b>${r.viol}</b></td>
      <td>${rateBadge(r.rate)}</td>
      <td class="date-cell">${esc(fmtDate(r.last))}</td>
      <td>${prodStatusChip(r.status)}</td>
      <td class="actions-cell"><div class="cdrop">
        <button class="link-btn" data-prodhist="${start + i}">History (${r.reports.length})</button>
      </div></td>
    </tr>`).join("") || `<tr><td colspan="10"><div class="empty">No products match.</div></td></tr>`;
  labelRecords($("#prod-tbody", el));
  stagger($("#prod-tbody", el) || el);
  $("#prod-pages", el).innerHTML = pagerHTML(state.prodPage, pages);
  wirePager($("#prod-pages", el), (v) => {
    state.prodPage = v === "prev" ? state.prodPage - 1 : v === "next" ? state.prodPage + 1 : +v;
    paintProducts(el, scans);
  });
  $$("[data-prodhist]", el).forEach((b) => b.addEventListener("click", (e) => {
    e.stopPropagation();
    const host = $("#prod-hist-host");
    const wasOpen = !!(host && host.classList.contains("open"));
    closeAllDrops(null);
    if (wasOpen) { closeProdHistPortal(); return; }
    const r = (state._prodRows || [])[+b.dataset.prodhist];
    if (!r) return;
    openProdHistPortal(b, r);
  }));
  $$("[data-prod]", el).forEach((b) => b.addEventListener("click", (e) => {
    e.stopPropagation();
    closeProdHistPortal();
    state.selectedRun = b.dataset.prod;
    navigate("details", b.dataset.prod);
  }));
  const re = () => { state.prodPage = 1; paintProducts(el, scans); };
  let deb = null;
  $("#prod-search", el).addEventListener("input", (e) => {
    clearTimeout(deb);
    deb = setTimeout(() => { state.prodSearch = e.target.value; re(); }, 400);
  });
  const brandsAll = [...new Set(scans.map((s) => s.brand).filter(Boolean))].sort();
  const catsAll = [...new Set(scans.map((s) => productCategory(s.product)))].sort();
  mountSingleDrop($("#pf-brand", el), {
    value: state.prodBrand,
    options: [{ value: "all", label: "All Brands" }, ...brandsAll.map((t) => ({ value: t, label: t }))],
    onPick: (v) => { state.prodBrand = v; re(); },
  });
  mountSingleDrop($("#pf-cat", el), {
    value: state.prodCat,
    options: [{ value: "all", label: "All Categories" }, ...catsAll.map((t) => ({ value: t, label: t }))],
    onPick: (v) => { state.prodCat = v; re(); },
  });
  mountSingleDrop($("#pf-viol", el), {
    value: state.prodViol,
    options: [{ value: "all", label: "Violation Type" }, ...["Labeling / Claims", "Net Quantity", "Packaging Integrity"].map((t) => ({ value: t, label: t }))],
    onPick: (v) => { state.prodViol = v; re(); },
  });
  mountSingleDrop($("#prod-sort", el), {
    value: state.prodSort,
    options: [
      { value: "violations", label: "Highest violations" },
      { value: "rate", label: "Highest rate" },
      { value: "scans", label: "Most scans" },
      { value: "recent", label: "Recently scanned" },
    ],
    onPick: (v) => { state.prodSort = v; re(); },
  });
}

function openProdHistPortal(b, r) {
  let host = $("#prod-hist-host");
  if (!host) {
    host = document.createElement("div");
    host.id = "prod-hist-host";
    host.addEventListener("click", (ev) => {
      const row = ev.target.closest("[data-prod]");
      if (row) { closeProdHistPortal(); state.selectedRun = row.dataset.prod; navigate("details", row.dataset.prod); }
    });
    document.body.appendChild(host);
  }
  host.innerHTML = `
    <div class="prod-hist-head"><b>${esc(r.displayName)}</b><div class="muted small">${esc(r.brand)} · all ${r.reports.length} scan${r.reports.length === 1 ? "" : "s"} on record</div></div>
    ${r.reports.slice(0, 8).map((rp) => `<button class="prod-hist-row" data-prod="${esc(rp.run_id)}">
        <span class="ph-top">${statusChip(rp.status)}<span>${esc(fmtDate(rp.date))}</span></span>
        <span class="ph-meta">${esc(rp.city || "—")} · ${esc(rp.officer_name || "—")} · ${esc((rp.run_id || "").slice(0, 8))}</span>
      </button>`).join("") || `<div class="prod-hist-more">No scans recorded.</div>`}
    ${r.reports.length > 8 ? `<div class="prod-hist-more">+${r.reports.length - 8} older — use filters above</div>` : ""}`;
  const br = b.getBoundingClientRect();
  const W = Math.min(340, window.innerWidth - 24);
  const hgt = Math.min(460, window.innerHeight - 24);
  let left = br.right - W;
  if (left < 12) left = Math.min(br.left + 12, window.innerWidth - W - 12);
  left = Math.max(12, Math.min(window.innerWidth - W - 12, left));
  host.style.left = left + "px";
  host.style.width = W + "px";
  host.style.maxHeight = hgt + "px";
  let top = br.bottom + 6;
  if (top + hgt > window.innerHeight - 8) top = Math.max(12, br.top - hgt - 6);
  top = Math.max(12, Math.min(window.innerHeight - hgt - 12, top));
  host.style.top = top + "px";
  host.style.transform = "";
  host.classList.add("open");
}

function closeProdHistPortal() {
  const host = $("#prod-hist-host");
  if (host) { host.classList.remove("open"); host.innerHTML = ""; }
}
if (!window._closeProdHist) {
  window._closeProdHist = (ev) => {
    const host = $("#prod-hist-host");
    if (host && host.classList.contains("open")) {
      if (ev.target && ev.target.closest && ev.target.closest("#prod-hist-host")) return;
      closeProdHistPortal();
    }
  };
  document.addEventListener("click", window._closeProdHist);
}

function paintInsights(el, scans, kpis) {
  const byBrand = Object.create(null);
  scans.forEach((s) => {
    byBrand[s.brand] = byBrand[s.brand] || { brand: s.brand, scans: 0, viol: 0, cats: {} };
    byBrand[s.brand].scans += 1;
    if (s.status === "NON-COMPLIANT") {
      byBrand[s.brand].viol += 1;
      scanViolCats(s).forEach((c) => { byBrand[s.brand].cats[c] = (byBrand[s.brand].cats[c] || 0) + 1; });
    }
  });
  const ranked = Object.values(byBrand).filter((b) => b.scans >= 3)
    .map((b) => ({ ...b, rate: 100 * b.viol / b.scans })).sort((a, b) => b.rate - a.rate);
  const dots = ["#a55152", "#93621f", "#337a66", "#386a95"];
  const ins = [];
  if (ranked.length && ranked[0].viol) {
    const top = ranked[0];
    const topCat = Object.entries(top.cats).sort((a, b) => b[1] - a[1])[0];
    ins.push(`${esc(top.brand)} has the highest violation rate (${top.rate.toFixed(1)}%)${topCat ? `, primarily due to ${esc(topCat[0].toLowerCase())} issues` : ""}.`);
  }
  const dv = kpis.delta.violations;
  if (dv == null) ins.push(`Tracking ${kpis.current.violations} violation${kpis.current.violations === 1 ? "" : "s"} in the selected period.`);
  else ins.push(`Violations are ${dv > 0 ? "up" : dv < 0 ? "down" : "unchanged at"} ${Math.abs(dv)}% compared to the previous ${kpis.days} days.`);
  const dr = kpis.delta.rate;
  if (dr == null) ins.push(`Compliance rate is ${kpis.current.rate}% in the selected period.`);
  else ins.push(`Compliance rate changed from ${kpis.previous.rate}% to ${kpis.current.rate}%.`);
  const catCounts = {};
  scans.forEach((s) => { const c = productCategory(s.product); if (s.status === "NON-COMPLIANT") catCounts[c] = (catCounts[c] || 0) + 1; });
  const topCat = Object.entries(catCounts).sort((a, b) => b[1] - a[1])[0];
  const totalV = kpis.current.violations;
  if (topCat && totalV) ins.push(`${esc(topCat[0])} category has the most violations (${Math.round(100 * topCat[1] / totalV)}% of total).`);
  $("#insights-list", el).innerHTML = ins.map((t, i) =>
    `<li><span class="dot" style="background:${dots[i % dots.length]}"></span><span>${t}</span></li>`).join("");

  const att = productRows(scans).filter((r) => r.scans >= 2 && r.viol > 0)
    .sort((a, b) => b.rate - a.rate).slice(0, 3);
  $("#attention-count", el).textContent = att.length;
  $("#attention-list", el).innerHTML = att.map((r) =>
    `<button class="att-row" data-att="${esc(r.lastRun)}">
       <span class="att-check"></span>
       <span class="att-main"><b>${esc(r.product.length > 30 ? r.product.slice(0, 29) + "…" : r.product)}</b>
       <span class="muted small">${r.rate.toFixed(1)}% violation rate · ${r.scans} scans</span></span>
       <span class="att-go">${I("arrowRight", 14)}</span>
     </button>`).join("") || `<div class="empty">Nothing needs attention.</div>`;
  $$("[data-att]", el).forEach((b) => b.addEventListener("click", () => {
    state.selectedRun = b.dataset.att;
    navigate("details", b.dataset.att);
  }));

  const acts = [];
  if (ranked.length && ranked[0].viol) acts.push(`Review ${ranked[0].brand} labeling process`);
  const dairyish = ranked.find((b) => /dairy|milk/i.test(b.brand) && b.viol);
  if (dairyish) acts.push(`Audit ${dairyish.brand} dairy line`);
  else if (ranked[1] && ranked[1].viol) acts.push(`Audit ${ranked[1].brand} packing line`);
  if (topCat) acts.push(`Check for recurring ${topCat[0].toLowerCase()} issues`);
  $("#actions-list", el).innerHTML = acts.map(a => `<p class="suggestion">${esc(a)}</p>`).join("")
    || `<div class="empty">${t("No recommendations for this period.")}</div>`;
}

function reportsQuery() {
  // Detailed selects are the source of truth; quick chips write into them.
  const p = new URLSearchParams({
    status: state.rep.status || "all",
    q: state.scanQuery || "",
    followup: state.rep.fu || "all",
    priority: state.rep.pri || "all",
  });
  return `/api/dashboard/scans?${p.toString()}`;
}

function followupShort(fu) {
  fu = fu || { status: "NONE" };
  const st = (fu.status || "NONE").toUpperCase();
  if (st === "NONE") return `<span class="muted">—</span>`;
  const cls = st === "RESOLVED" ? "COMPLIANT" : st === "ESCALATED" || st === "OVERDUE" ? "NON-COMPLIANT" : "REVIEW";
  const label = st.charAt(0) + st.slice(1).toLowerCase().replace("_", " ");
  const tip = `${st}${fu.priority ? " · " + fu.priority : ""}${fu.assignee_name || fu.assignee_officer_id ? " → " + (fu.assignee_name || fu.assignee_officer_id) : ""}${fu.due_date ? " · due " + fmtDate(fu.due_date) : ""}${fu.note ? " · " + fu.note : ""}`;
  return `<span class="status-chip sm ${cls}" title="${esc(tip)}"><span class="status-dot"></span>${esc(label)}</span>`;
}

async function vReports(el, opts = {}) {
  const seq = state.navSeq;
  const data = (await apiCached(reportsQuery())).data;
  if (seq !== state.navSeq) return;
  state._repScans = data.scans || [];
  state.repPage = 1;
  const advActive = state.rep.status !== "all" || state.rep.fu !== "all" || state.rep.pri !== "all";
  el.innerHTML = `
    <div class="card rep-card page-fill">
      <div class="toolbar">
        <div class="chip-row" id="rep-filters">
          ${[["all", "All"], ["COMPLIANT", "Compliant"], ["NON-COMPLIANT", "Non-Compliant"], ["REVIEW", "Review"]].map(([f, l]) =>
            `<button class="f-chip${state.rep.status === f && state.rep.fu === "all" ? " active" : ""}" data-f="${f}">${l}</button>`).join("")}
          <button class="f-chip${state.rep.fu === "open" ? " active" : ""}" data-f="__followup">Needs Follow-up</button>
        </div>
        <div class="rep-tools">
          <input class="search" id="rep-search" placeholder="Search product, brand, official…" value="${esc(state.scanQuery)}" autocomplete="off">
          <button class="btn btn-outline btn-sm${advActive ? " has-filters" : ""}" id="rep-filter-btn" title="Detailed filters">Filters${advActive ? " •" : ""}</button>
          <button class="btn btn-outline btn-sm" id="rep-refresh" title="Reload reports">Refresh</button>
        </div>
      </div>
      <div class="filter-panel${state.repFiltersOpen ? " open" : ""}" id="rep-filter-panel">
        <div class="cs-field"><span>Status</span><div class="cdrop" id="rf-status"></div></div>
        <div class="cs-field"><span>Follow-up</span><div class="cdrop" id="rf-fu"></div></div>
        <div class="cs-field"><span>Priority</span><div class="cdrop" id="rf-pri"></div></div>
        <button class="btn btn-outline btn-sm" id="rf-clear">Clear</button>
      </div>
      <div class="grow" style="overflow-x:auto;">
      <table class="data prod-table">
        <thead><tr><th>S.No</th><th>Date</th><th>Product</th><th>Brand</th><th>Location</th><th>Official</th><th>Status</th><th>Follow-up</th><th>Actions</th></tr></thead>
        <tbody id="rep-tbody"></tbody>
      </table>
      </div>
      <div class="pager" id="rep-pages"></div>
    </div>`;
  // Rows per page fills the viewport — no page scroll, pager handles the rest.
  state.repPer = fitPer(el.querySelector("table.data"), 62, 170);
  paintRepPage(el);
  requestAnimationFrame(() => {
    if (seq !== state.navSeq) return;
    const better = refinePer(el, 62);
    if (better && better !== state.repPer) { state.repPer = better; paintRepPage(el); }
  });
  $$("#rep-filters .f-chip", el).forEach((c) => c.addEventListener("click", () => {
    if (c.dataset.f === "__followup") {
      state.rep = { status: "all", fu: "open", pri: state.rep.pri };
    } else {
      state.rep = { status: c.dataset.f, fu: "all", pri: state.rep.pri };
    }
    navigate("reports");
  }));
  const refreshBtn = $("#rep-refresh", el);
  if (refreshBtn) refreshBtn.addEventListener("click", () => { invalidate("/api/dashboard/scans"); navigate("reports", null, { force: true }); });
  const filterBtn = $("#rep-filter-btn", el);
  if (filterBtn) filterBtn.addEventListener("click", () => {
    state.repFiltersOpen = !state.repFiltersOpen;
    $("#rep-filter-panel", el)?.classList.toggle("open", state.repFiltersOpen);
  });
  const statusLabel = (s) => s === "all" ? "All statuses" : s.charAt(0) + s.slice(1).toLowerCase().replace("_", " ");
  mountSingleDrop($("#rf-status", el), {
    value: state.rep.status,
    options: ["all", "COMPLIANT", "NON-COMPLIANT", "REVIEW"].map((s) => ({ value: s, label: statusLabel(s) })),
    onPick: (v) => { state.rep.status = v; navigate("reports"); },
  });
  mountSingleDrop($("#rf-fu", el), {
    value: state.rep.fu,
    options: [["all", "All follow-ups"], ["open", "Needs attention"], ["OPEN", "Open"], ["ASSIGNED", "Assigned"], ["IN_PROGRESS", "In progress"], ["OVERDUE", "Overdue"], ["ESCALATED", "Escalated"], ["RESOLVED", "Resolved"], ["NONE", "None"]].map(([value, label]) => ({ value, label })),
    onPick: (v) => { state.rep.fu = v; navigate("reports"); },
  });
  mountSingleDrop($("#rf-pri", el), {
    value: state.rep.pri,
    options: ["all", "high", "medium", "low"].map((s) => ({ value: s, label: s === "all" ? "All priorities" : s })),
    onPick: (v) => { state.rep.pri = v; navigate("reports"); },
  });
  const clear = $("#rf-clear", el);
  if (clear) clear.addEventListener("click", () => {
    state.rep = { status: "all", fu: "all", pri: "all" };
    state.scanQuery = "";
    navigate("reports");
  });
  const search = $("#rep-search", el);
  let deb = null;
  search.addEventListener("input", () => {
    clearTimeout(deb);
    const val = search.value;
    t = setTimeout(async () => {
      state.scanQuery = val;
      // Update rows in place — no full re-render, no focus loss while typing.
      try {
        const seq = state.navSeq;
        const fresh = await api(reportsQuery());
        if (seq !== state.navSeq) return;
        state._repScans = fresh.scans || [];
        state.repPage = 1;
        paintRepPage(el);
      } catch (e) { /* keep typed text on failure */ }
    }, 450);
  });
  wireReportRows(el);
}

// Rows per page fills the viewport: table top → bottom chrome leaves room
// for exactly N rows, pager handles the rest. No page-level scrolling.
function fitPer(tableEl, rowH, chrome) {
  try {
    const top = tableEl.getBoundingClientRect().top;
    return Math.max(5, Math.min(40, Math.floor((window.innerHeight - top - chrome) / rowH)));
  } catch (e) { return 9; }
}

// Measure REAL row height after first render and recompute per-page so the
// container fills the viewport exactly (no wasted space on page 1).
function refinePer(el, rowHFallback) {
  try {
    const table = el.querySelector("table.data");
    const row = table && table.querySelector("tbody tr");
    if (!row) return null;
    const rowH = row.offsetHeight || rowHFallback;
    if (rowH < 20) return null;
    const thead = table.querySelector("thead");
    const pager = el.querySelector(".pager");
    const chrome = (thead ? thead.offsetHeight : 36) + (pager && pager.childElementCount ? pager.offsetHeight + 12 : 0) + 76;
    const avail = window.innerHeight - table.getBoundingClientRect().top - chrome;
    if (avail < rowH * 5) return null;
    return Math.max(5, Math.min(40, Math.floor(avail / rowH)));
  } catch (e) { return null; }
}

function paintRepPage(el) {
  const scans = state._repScans || [];
  const per = state.repPer || 9;
  const pages = Math.max(1, Math.ceil(scans.length / per));
  state.repPage = Math.min(Math.max(1, state.repPage), pages);
  const start = (state.repPage - 1) * per;
  const tb = $("#rep-tbody", el);
  if (tb) {
    tb.innerHTML = reportsRows(scans.slice(start, start + per), start);
    labelRecords(tb);
    stagger(tb.parentElement || el);
    wireReportRows(el);
  }
  const pg = $("#rep-pages", el);
  if (pg) {
    pg.innerHTML = pagerHTML(state.repPage, pages);
    wirePager(pg, (v) => {
      state.repPage = v === "prev" ? state.repPage - 1 : v === "next" ? state.repPage + 1 : +v;
      paintRepPage(el);
    });
  }
}

function pagerHTML(page, pages) {
  if (pages <= 1) return "";
  // Windowed page numbers — never overflows the card no matter the page count.
  const nums = [];
  const push = (v) => { if (!nums.includes(v)) nums.push(v); };
  if (pages <= 7) {
    for (let i = 1; i <= pages; i++) push(i);
  } else {
    push(1);
    if (page > 3) nums.push("…");
    for (let i = Math.max(2, page - 1); i <= Math.min(pages - 1, page + 1); i++) push(i);
    if (page < pages - 2) nums.push("…");
    push(pages);
  }
  return `<button data-pg="prev"${page <= 1 ? " disabled" : ""}>‹</button>` +
    nums.map((n) => n === "…" ? `<span class="pg-ellipsis">…</span>`
      : `<button data-pg="${n}"${page === n ? " class='on'" : ""}>${n}</button>`).join("") +
    `<button data-pg="next"${page >= pages ? " disabled" : ""}>›</button>`;
}

function wirePager(host, go) {
  $$("[data-pg]", host).forEach((b) => b.addEventListener("click", () => go(b.dataset.pg)));
}

// Repeat column labels within each record when the table stacks on a phone.
function labelRecords(body) {
  const headers = [...body.closest("table").tHead.rows[0].cells].map(th => t(th.textContent.trim()));
  for (const row of body.rows) {
    for (const cell of row.cells) {
      if (cell.colSpan === 1) cell.dataset.label = headers[cell.cellIndex];
    }
  }
}

function reportsRows(scans, start = 0) {
  if (!scans.length) return `<tr><td colspan="9"><div class="empty">No scans match.</div></td></tr>`;
  return scans.map((s, i) => {
    const prod = String(s.product ?? "—");
    const brand = String(s.brand ?? "—");
    const sub = String(s.inspection_id || String(s.run_id || "").slice(0, 8) || "—");
    return `<tr class="tr-anim">
      <td class="muted">${start + i + 1}</td>
      <td class="date-cell">${esc(fmtDate(s.date))}</td>
      <td><div class="prod-cell"><div><b>${esc(prod.length > 26 ? prod.slice(0, 25) + "…" : prod)}</b><div class="muted small">${esc(sub)}</div></div></div></td>
      <td>${esc(brand.length > 18 ? brand.slice(0, 17) + "…" : brand)}</td>
      <td>${esc(s.city)}</td>
      <td>${esc(s.officer_name)}</td>
      <td>${statusChip(s.status)}</td>
      <td>${followupShort(s.follow_up)}</td>
      <td class="actions-cell"><button class="link-btn" data-run="${esc(s.run_id)}">View</button></td>
    </tr>`;
  }).join("");
}

function wireReportRows(el) {
  $$("[data-run]", el).forEach((b) => b.addEventListener("click", () => {
    state.selectedRun = b.dataset.run;
    navigate("details", b.dataset.run);
  }));
}

/* ================= case file: end-to-end follow-up & investigation ================= */
function caseStage(fu) {
  fu = fu || {};
  const st = String(fu.stage || "").toLowerCase();
  const s = String(fu.status || "NONE").toUpperCase();
  if (st === "resolved" && ["OPEN", "ASSIGNED", "IN_PROGRESS", "OVERDUE", "ESCALATED"].includes(s)) return "notice";
  if (["notice", "challan", "verification", "legal", "resolved"].includes(st)) return st;
  if (st === "none") {
    // Legacy auto-opened docs carry stage:"none" (never explicitly initiated) —
    // derive the real stage from status so the pipeline matches the server.
    if (s === "NONE") return "none";
    if (s === "RESOLVED") return "resolved";
    if (s === "ESCALATED") return "legal";
    if (s === "IN_PROGRESS") return "verification";
    return "notice";
  }
  if (s === "NONE") return "none";
  if (s === "RESOLVED") return "resolved";
  if (s === "ESCALATED") return "legal";
  if (s === "IN_PROGRESS") return "verification";
  return "notice";
}

// Auto-opened follow-ups (raised by the system from a NON-COMPLIANT/REVIEW
// scan) are already initiated — the inspecting officer owns the re-visit and
// the SLA is live, so the supervisor is never asked to press "Initiate".
function fuAutoInitiated(fu) {
  fu = fu || {};
  if (fu.initiated_at) return true;
  const note = String(fu.note || "");
  if (/auto-opened|auto opened/i.test(note)) return true;
  return Array.isArray(fu.history) && fu.history.some((e) =>
    String(e.action || "") === "open" && String(e.by || "") === "system" && /auto/i.test(String(e.note || "")));
}

function autoInitiatedStage(fu) {
  return fuAutoInitiated(fu) && caseStage(fu) === "none" ? "notice" : caseStage(fu);
}

function caseSla(fu) {
  // System SLA countdown — the supervisor never sets dates.
  try {
    if (!fu || !fu.due_date) return null;
    const days = Math.ceil((new Date(fu.due_date).getTime() - Date.now()) / 864e5);
    const due = new Date(fu.due_date).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
    return { days, overdue: days < 0, due };
  } catch (e) { return null; }
}

function inr(n) {
  try { return "₹" + Number(n || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  catch (e) { return "₹" + String(n ?? "—"); }
}

function casePill(stage, fu) {
  const map = {
    none: ["grey", "No Case"],
    notice: ["blue", "Follow-up: Open"],
    verification: ["amber", "Under Review"],
    challan: ["red", "Challan Issued · Unpaid"],
    legal: ["red", "Escalated — Legal"],
    resolved: ["green", "Resolved"],
  };
  const m = map[stage] || map.none;
  let extra = "";
  if (stage === "resolved" && fu && fu.resolution) {
    extra = { review_passed: "Review passed", challan_paid: "Challan paid", legal_closed: "Legal closed" }[fu.resolution] || "";
  }
  return `<span class="case-pill ${m[0]}">${esc(m[1])}${extra ? ` · ${esc(extra)}` : ""}</span>`;
}

const CASE_STEPS = [
  { id: "inspection", n: 1, label: "Inspection", icon: "doc" },
  { id: "notice", n: 2, label: "Notice", icon: "bell" },
  { id: "challan", n: 3, label: "Challan", icon: "rupee" },
  { id: "verification", n: 4, label: "Verification", icon: "target" },
  { id: "reinspection", n: 5, label: "Re-inspection", icon: "search" },
  { id: "escalation", n: 6, label: "Escalation", icon: "gavel" },
];

function stepStates(stage, fu, revisits) {
  fu = fu || {};
  const hasChallan = !!(fu.challan && fu.challan.number);
  const hasLegal = !!(fu.legal && fu.legal.reference);
  const reinspected = (revisits && revisits.length > 0) || !!fu.awaiting_challan ||
    ["verification", "challan", "legal"].includes(stage) ||
    (stage === "resolved" && (hasChallan || fu.resolution === "review_passed"));
  return {
    inspection: "done",
    notice: stage === "none" ? "pending" : stage === "notice" ? "current" : "done",
    challan: hasChallan ? (stage === "challan" ? "current" : "done") : "pending",
    verification: stage === "verification" ? "current" : (fu.resolution === "review_passed" ? "done" : "pending"),
    reinspection: stage === "none" ? "pending" : (reinspected ? "done" : "current"),
    escalation: stage === "legal" ? "current" : (hasLegal ? "done" : "pending"),
  };
}

function stepSub(id, st, fu, sla) {
  if (st === "pending") return "Pending";
  if (id === "inspection" || st === "done") return "Completed";
  if (id === "notice") return sla ? `Due: ${sla.due}` : "In progress";
  if (id === "challan") return fu.challan ? `${fu.challan.number} · Unpaid` : "Ready to raise";
  if (id === "verification") return "Pending review";
  if (id === "reinspection") return "Awaiting re-visit";
  if (id === "escalation") return "Legal notice sent";
  return "In progress";
}

function paintStepper(stage, fu, sla, revisits) {
  const states = stepStates(stage, fu, revisits);
  return `<div class="wf-steps">` + CASE_STEPS.map((s, i) => {
    const st = states[s.id];
    const sub = stepSub(s.id, st, fu, sla);
    const nodeCls = st === "done" ? "done" : st === "current" ? "current" : "";
    const subCls = st === "done" ? "ok" : st === "current" ? "cur" : "";
    const prevDone = i > 0 && states[CASE_STEPS[i - 1].id] === "done";
    return `${i ? `<span class="wf-line${prevDone || st === "done" ? " done" : ""}"></span>` : ""}
      <div class="wf-step">
        <span class="wf-node ${nodeCls}">${st === "done" ? I("check", 18) : st === "current" ? I(s.icon, 18) : s.n}</span>
        <div class="wf-lbl">${s.n}. ${esc(s.label)}</div>
        <div class="wf-sub ${subCls}">${esc(sub)}</div>
      </div>`;
  }).join("") + `</div>`;
}



const TL_META = {
  initiate: ["bell", "Follow-up initiated"],
  generate_notice: ["doc", "Notice generated"],
  record_outcome: ["search", "Re-inspection outcome"],
  generate_challan: ["rupee", "Challan generated"],
  mark_challan_paid: ["check", "Challan paid"],
  escalate_legal: ["gavel", "Escalated to legal"],
  resolve_case: ["check", "Case resolved"],
  reopen_case: ["rotate", "Case reopened"],
  reopen: ["rotate", "Case reopened"],
  open: ["flag", "Follow-up opened"],
  assign: ["user", "Officer assigned"],
  accept: ["user", "Accepted by officer"],
  resolve: ["check", "Marked resolved"],
  escalate: ["gavel", "Escalated"],
  revisit: ["search", "Re-visit recorded"],
  note: ["pencil", "Note added"],
};

function nextStepCard(stage, fu) {
  if (stage === "none") return { t: "Initiate follow-up", s: "Use Follow-up Actions →" };
  if (stage === "notice" && !fu.awaiting_challan) return { t: "Awaiting re-inspection", s: "Record outcome from the action panel" };
  if (stage === "notice") return { t: "If non-compliant", s: "Raise a challan from the action panel" };
  if (stage === "verification") return { t: "Supervisor review", s: "Verify & close from the action panel" };
  if (stage === "challan") return { t: "If challan is not paid", s: "Escalate to legal from the action panel" };
  if (stage === "legal") return { t: "Legal proceedings", s: "Close when concluded from the action panel" };
  return null;
}

function tlCards(fu) {
  return (fu.history || []).map((ev) => {
    const m = TL_META[ev.action] || ["dot", String(ev.action || "Update").replace(/_/g, " ")];
    const doc = ev.doc || null;
    const sub = doc ? `${doc.type === "legal" ? "Legal notice" : doc.type.charAt(0).toUpperCase() + doc.type.slice(1)} · Version ${doc.version}` :
      (ev.note && ev.note.length > 64 ? ev.note.slice(0, 63) + "…" : (ev.note || ""));
  return { at: ev.at, icon: m[0], title: m[1], sub,
      link: doc ? `<button class="link-btn" data-cdoc="${esc(doc.type)}">View</button>` : "" };
  });
}

function tlStripHTML(c) {
  return `<div class="tl-card"><span class="tl-ic">${I(c.icon || "dot", 14)}</span>
    <div class="tl-time">${esc(fmtDate(c.at))}</div><b>${esc(c.title)}</b>
    ${c.sub ? `<div class="muted small">${esc(c.sub)}</div>` : ""}${c.link || ""}</div>`;
}

async function vDetails(el, runId) {
  if (!runId) {
    el.innerHTML = `<div class="card"><div class="empty">Select a report from the <b>Reports</b> table to inspect it here.</div>
      <div style="text-align:center;"><button class="btn btn-outline btn-sm" id="go-reports">Open reports</button></div></div>`;
    $("#go-reports").addEventListener("click", () => navigate("reports"));
    return;
  }
  if (state._detKey !== runId) { state._detKey = runId; state.detTab = null; state.caseUI = null; }
  const seq = state.navSeq;
  const d = (await apiCached(`/api/dashboard/scans/${encodeURIComponent(runId)}`)).data;
  if (seq !== state.navSeq) return;
  if (d.error) {
    el.innerHTML = `<div class="card"><div class="empty">${esc(d.error)}</div></div>`;
    return;
  }
  const r = d.result || {};
  const fu = d.follow_up || { status: "NONE", history: [] };
  const stage = autoInitiatedStage(fu);
  if (!state.detTab) state.detTab = stage === "none" ? "overview" : "followup";
  const tab = state.detTab;
  const sla = caseSla(fu);
  const revisits = d.revisits || [];
  const checks = (r.compliance && r.compliance.checks) || [];
  const issues = checks.filter((c) => c.status !== "PASS");
  const firstImg = r.images && r.images[0];
  const thumb = firstImg ? (firstImg.annotated_url || "") : "";
  const cat = productCategory(d.product);

  const tabs = [["overview", "Overview"], ["report", "Inspection Report"], ["followup", "Follow-up"],
    ["challan", "Challan"], ["legal", "Legal Notice"], ["docs", "Documents"], ["history", "History"]];
  el.innerHTML = `
    <div class="case-top">
      <button class="back-link" id="det-back" style="margin:0;">${I("arrowLeft", 15)} Back to reports</button>
      <div class="case-top-btns">
        <button class="btn btn-outline btn-sm" id="det-export">${I("download")} Export Report</button>
        <button class="btn btn-outline btn-sm" id="det-refresh">${I("refresh")} Refresh</button>
      </div>
    </div>
    <div class="card case-head">
      ${thumb ? `<img class="case-thumb" src="${esc(thumb)}" alt="Product">` : `<span class="case-thumb empty">${I("box", 26)}</span>`}
      <div class="case-title-block">
        <div class="case-name">${esc(d.product || "—")}</div>
        <div class="case-brand">${esc(d.brand || "")}</div>
        <div class="case-chips"><span class="cat-ref">${esc(cat)}</span><span class="cat-ref">${esc(d.city || "")}</span></div>
      </div>
      <div class="case-meta">
        <div><span>Inspection Date</span><b class="mi">${I("clock")}${esc(fmtDate(d.date))}</b></div>
        <div><span>Location</span><b class="mi">${I("pin")}${esc(d.city || "—")}</b></div>
        <div><span>Official</span><b class="mi">${I("user")}${esc(d.officer_name || "—")}</b></div>
        <div><span>Report ID</span><b class="mi">${I("doc")}${esc(d.inspection_id || runId)}</b></div>
      </div>
      <div class="case-pills">${statusChip(d.status)}${casePill(stage, fu)}</div>
    </div>
    <div class="case-tabs">${tabs.map(([v, l]) =>
      `<button class="case-tab${tab === v ? " active" : ""}" data-dtab="${v}">${l}</button>`).join("")}</div>
    <div id="det-tab"></div>`;
  $("#det-back").addEventListener("click", () => navigate("reports"));
  $("#det-refresh").addEventListener("click", () => { invalidate("/api/dashboard/scans"); navigate("details", runId, { force: true }); });
  $("#det-export").addEventListener("click", () => { state.selectedRun = runId; navigate("report", runId); });
  $$("[data-dtab]", el).forEach((b) => b.addEventListener("click", () => {
    state.detTab = b.dataset.dtab;
    navigate("details", runId);
  }));
  const host = $("#det-tab", el);
  if (tab === "followup") paintFollowupTab(host, runId, d, fu, stage, sla, revisits, issues);
  else if (tab === "overview") {
    paintOverviewTab(host, runId, d, fu, r, issues, revisits);
    if (r.catalogue) {
      const panel = document.createElement("section");
      panel.className = "catalogue";
      renderCatalogue(panel, r, LANG);
      host.prepend(panel);
    }
  }
  else if (tab === "report") paintCaseReportTab(host, runId, d, fu, issues, revisits);
  else if (tab === "challan") paintChallanTab(host, runId, d, fu, stage);
  else if (tab === "legal") paintLegalTab(host, runId, d, fu, stage);
  else if (tab === "docs") paintDocsTab(host, runId, d, fu);
  else paintHistoryTab(host, fu);
}

function paintFollowupTab(host, runId, d, fu, stage, sla, revisits, issues) {
  const ui = state.caseUI || {};
  const assignee = fu.assignee_name || fu.assignee_officer_id || d.officer_name || "—";
  const stagePill = { none: ["grey", "Not started"], notice: ["blue", "Action Required"],
    verification: ["amber", "Action Required"], challan: ["red", "Action Required"],
    legal: ["red", "Escalated"], resolved: ["green", "Completed"] }[stage];
  const stageHeads = {
    none: ["Stage 1: Initiation", "No follow-up yet. Initiating auto-assigns the inspecting officer and sends the first notice with a 7-day system response deadline."],
    notice: ["Stage 2: Notice & Response", "Notice sent to the enterprise — track the response and re-inspection. If still non-compliant, raise a challan."],
    verification: ["Stage 4: Verification & Review", "Re-inspection shows the enterprise is compliant. Review the outcome and close the case."],
    challan: ["Stage 3: Challan", "Challan raised and payable. Confirm payment when received — or escalate to legal if it stays unpaid."],
    legal: ["Stage 6: Legal Escalation", "Unpaid challan escalated to legal. A legal notice has been generated — close the case when proceedings conclude."],
    resolved: ["Case Resolved", "This investigation is closed. Reopen it if the issue returns."],
  };
  const sHead = stageHeads[stage];
  const sTitle = sHead[0], sDesc = sHead[1];
  const prevStage = { none: "—", notice: "Inspection (Completed)", verification: "Notice (Completed)",
    challan: "Notice (Completed)", legal: "Challan (Issued)", resolved: "—" }[stage];

  let metaRows = "";
  const prevLine = `<div class="det-kv"><span class="k">Previous Stage</span><span class="v"><span class="v-tick">${I("check", 14)}</span> ${esc(prevStage)}</span></div>`;
  if (stage === "none") {
    metaRows = `<div class="det-kv"><span class="k">Inspecting Officer</span><span class="v">${esc(d.officer_name || "—")}</span></div>
      <div class="det-kv"><span class="k">Report Status</span><span class="v">${esc(d.status || "—")}</span></div>
      <div class="det-kv"><span class="k">Previous Stage</span><span class="v">Inspection (Completed)</span></div>`;
  } else if (stage === "notice") {
    metaRows = `<div class="det-kv"><span class="k">Assigned Officer</span><span class="v"><span class="mi">${I("user", 14)}${esc(assignee)}</span></span></div>
      <div class="det-kv"><span class="k">Response Due</span><span class="v"><span class="mi">${I("clock", 14)}${esc(sla ? sla.due : "—")}</span></span></div>
      <div class="det-kv"><span class="k">SLA</span><span class="v"><span class="mi">${I("target", 14)}${fu.sla_days || 7} days${sla ? (sla.overdue ? ` · <b style="color:var(--danger-fg)">${-sla.days}d overdue</b>` : ` · ${sla.days}d remaining`) : ""}</span></span></div>
      ${prevLine}`;
  } else if (stage === "verification") {
    metaRows = `<div class="det-kv"><span class="k">Assigned Officer</span><span class="v"><span class="mi">${I("user", 14)}${esc(assignee)}</span></span></div>
      <div class="det-kv"><span class="k">Re-inspection</span><span class="v"><b style="color:var(--success-fg)">Compliant</b></span></div>
      ${prevLine}`;
  } else if (stage === "challan") {
    const ch = fu.challan || {};
    metaRows = `<div class="det-kv"><span class="k">Challan No</span><span class="v">${esc(ch.number || "—")}</span></div>
      <div class="det-kv"><span class="k">Amount</span><span class="v"><b>${esc(inr(ch.amount))}</b></span></div>
      <div class="det-kv"><span class="k">Payment</span><span class="v" style="color:var(--danger-fg)"><b>Unpaid</b></span></div>
      ${prevLine}`;
  } else if (stage === "legal") {
    const lg = fu.legal || {}, ch = fu.challan || {};
    metaRows = `<div class="det-kv"><span class="k">Legal Ref</span><span class="v">${esc(lg.reference || "—")}</span></div>
      <div class="det-kv"><span class="k">Challan</span><span class="v">${esc(ch.number || "—")} · ${esc(inr(ch.amount))} · Unpaid</span></div>
      ${prevLine}`;
  } else {
    const resLbl = { review_passed: "Compliant on re-inspection — supervisor review passed",
      challan_paid: "Challan paid in full", legal_closed: "Legal proceedings concluded" }[fu.resolution || ""] || "Closed";
    metaRows = `<div class="det-kv"><span class="k">Resolution</span><span class="v">${esc(resLbl)}</span></div>
      <div class="det-kv"><span class="k">Closed On</span><span class="v">${I("calendar", 14)} ${esc(fu.resolved_at ? fmtDate(fu.resolved_at) : "—")}</span></div>
      ${fu.challan ? `<div class="det-kv"><span class="k">Challan</span><span class="v">${esc(fu.challan.number || "—")} · ${esc(inr(fu.challan.amount))}</span></div>` : ""}
      ${fu.legal ? `<div class="det-kv"><span class="k">Legal Ref</span><span class="v">${esc(fu.legal.reference || "—")}</span></div>` : ""}`;
  }

  const noticeVer = fu.notice ? fu.notice.version : 0;
  const initiated = fu.initiated_at || fuAutoInitiated(fu);
  const docsCount = (fu.history || []).filter((ev) => ev.doc).length + 1; // + inspection report
  const docsLink = `<div class="muted" style="margin-top:12px;display:flex;align-items:center;gap:7px;">${I("info", 15)}<span>Case documents auto-generate as the case moves — <button class="link-btn" data-cgoto="docs">${docsCount} document${docsCount === 1 ? "" : "s"} · View in Documents</button></span></div>`;

  let banner = "";
  if (stage === "notice" && !initiated) {
    banner = `<div class="callout">${I("info", 15)}<span>This follow-up was auto-opened — <b>initiate</b> it from the Follow-up Actions panel to assign ${esc(d.officer_name || "the inspecting officer")} and send Notice v1.</span></div>`;
  } else if (stage === "notice" && fu.awaiting_challan) {
    banner = `<div class="callout">${I("info", 15)}<span>Re-inspection found the enterprise <b>still non-compliant</b> — ready to raise a challan.</span></div>`;
  } else if (stage === "notice" && noticeVer) {
    banner = `<div class="callout">${I("info", 15)}<span>The notice has been generated. Awaiting response from the enterprise. <button class="link-btn" data-cdoc="notice" style="margin-left:8px;">${I("doc", 13)} View Notice</button> <button class="link-btn" data-cact="gen_notice">Re-send</button></span></div>`;
  } else if (stage === "challan") {
    banner = `<div class="callout">${I("info", 15)}<span>Challan <b>${esc((fu.challan || {}).number || "")}</b> is unpaid. Confirm payment when received, or escalate to legal.</span></div>`;
  }

  const acts = [];
  const doneRow = (t, s) => `<div class="case-act done"><span class="ca-ic ok">${I("check")}</span><span class="ca-main"><b>${t}</b><span class="muted small">${s}</span></span></div>`;
  const lockRow = (t, s) => `<div class="case-act locked"><span class="ca-ic">${I("arrowRight", 14)}</span><span class="ca-main"><b>${t}</b><span class="muted small">${s}</span></span></div>`;
  const goRow = (t, s, act, extra = "", ic = "doc") => `<button class="case-act" data-cact="${act}"><span class="ca-ic">${I(ic)}</span><span class="ca-main"><b>${t}</b><span class="muted small">${s}</span></span><span class="att-go">${I("arrowRight", 14)}</span>${extra}</button>`;
  if (stage === "none") {
    acts.push(goRow("Initiate Follow-up", "Send notice to assigned officer", "initiate"));
  } else if (!initiated) {
    acts.push(goRow("Initiate Follow-up", `Adopt case — assign ${assignee} & send Notice v1`, "initiate"));
  } else {
    acts.push(doneRow("Initiate Follow-up", `Notice v${noticeVer} sent to ${assignee}`));
  }
  if (stage === "notice" && !fu.awaiting_challan && initiated) {
    acts.push(ui.expand === "outcome"
      ? `<div class="case-act-form"><b>Re-inspection outcome</b><div class="row-actions">
           <button class="btn btn-gradient btn-sm" data-cact="outcome_ok">Compliant</button>
           <button class="btn btn-outline btn-sm" data-cact="outcome_bad">Non-Compliant</button>
           <button class="btn btn-outline btn-sm" data-cact="cancel">Cancel</button></div></div>`
      : goRow("Record Re-inspection", "Compliant or still non-compliant?", "outcome"));
  } else if (stage !== "none") {
    acts.push(doneRow("Record Re-inspection", "Outcome recorded"));
  }
  if (stage === "notice" && fu.awaiting_challan) {
    acts.push(ui.expand === "challan"
      ? `<div class="case-act-form"><b>Raise challan</b><div class="inline-form">
           <input id="ch-amt" type="number" min="1" step="1" placeholder="Amount in ₹" value="${esc(ui.amount || "")}">
           <button class="btn btn-gradient btn-sm" data-cact="challan_go">Generate</button>
           <button class="btn btn-outline btn-sm" data-cact="cancel">Cancel</button></div></div>`
      : goRow("Generate Challan", "Enterprise still non-compliant", "challan"));
  } else {
    acts.push(fu.challan && fu.challan.number ? doneRow("Generate Challan", `${fu.challan.number} · ${inr(fu.challan.amount)}`) : lockRow("Generate Challan", "If still non-compliant after follow-up"));
  }
  if (stage === "challan") {
    acts.push(ui.expand === "legal"
      ? `<div class="case-act-form"><b>Escalate to legal?</b><div class="row-actions">
           <button class="btn btn-gradient btn-sm" data-cact="legal_go">Confirm Escalation</button>
           <button class="btn btn-outline btn-sm" data-cact="cancel">Cancel</button></div></div>`
      : goRow("Generate Legal Notice", "If challan is not paid", "legal"));
  } else {
    acts.push(fu.legal && fu.legal.reference ? doneRow("Generate Legal Notice", fu.legal.reference) : lockRow("Generate Legal Notice", "If challan is not paid"));
  }
  if (stage === "challan") {
    acts.push(ui.expand === "paid"
      ? `<div class="case-act-form"><b>Confirm challan payment of ${esc(inr((fu.challan || {}).amount))}?</b><div class="row-actions">
           <button class="btn btn-gradient btn-sm" data-cact="paid_go">Confirm Paid</button>
           <button class="btn btn-outline btn-sm" data-cact="cancel">Cancel</button></div></div>`
      : goRow("Mark Challan Paid", "Payment confirmed manually", "paid"));
  }
  if (stage === "verification" || stage === "legal") {
    acts.push(ui.expand === "resolve"
      ? `<div class="case-act-form"><b>Close this case?</b><div class="row-actions">
           <button class="btn btn-gradient btn-sm" data-cact="resolve_go">Mark as Resolved</button>
           <button class="btn btn-outline btn-sm" data-cact="cancel">Cancel</button></div></div>`
      : goRow("Mark as Resolved", "Close the case", "resolve"));
  } else {
    acts.push(stage === "resolved" ? doneRow("Mark as Resolved", "Case closed") : lockRow("Mark as Resolved", "Close the case"));
  }
  if (stage === "resolved") {
    acts.push(ui.expand === "reopen"
      ? `<div class="case-act-form"><b>Reopen this case?</b><div class="row-actions">
           <button class="btn btn-gradient btn-sm" data-cact="reopen_go">Reopen</button>
           <button class="btn btn-outline btn-sm" data-cact="cancel">Cancel</button></div></div>`
      : goRow("Reopen Case", "Issue has returned", "reopen"));
  }

  const notes = (fu.notes || []).slice().reverse();
  const notesHtml = notes.length ? notes.map((n) =>
    `<div class="note-item"><span class="note-ic">${I("pencil", 14)}</span><div><b>${esc(n.by_name || n.by || "")}</b>
     <span class="muted small"> · ${esc(fmtDate(n.at))}</span><div>${esc(n.text)}</div></div></div>`).join("")
    : `<div class="empty">No notes yet.</div>`;

  const cards = tlCards(fu);
  const strip = cards.slice(-8).map(tlStripHTML).join("");
  const next = nextStepCard(stage, fu);
  const nextHtml = next ? `<div class="tl-card next"><span class="tl-ic">${I("clock", 14)}</span>
    <div class="tl-time">Next event</div><b>${esc(next.t)}</b><div class="muted small">${esc(next.s)}</div></div>` : "";

  host.innerHTML = `
    <div class="case-grid">
      <div>
        <div class="card">
          <h2>Follow-up Workflow</h2>
          <p class="sub">Track the progress of every stage — documents generate automatically.</p>
          ${paintStepper(stage, fu, sla, revisits)}
          <div class="stage-card">
            <div class="stage-head"><span class="doc-ic">${I("clipboard", 16)}</span>
              <div><b>${esc(sTitle)}</b><div class="muted small">${esc(sDesc)}</div></div>
              <span class="stage-pill ${stagePill[0]}" style="margin-left:auto;">${esc(stagePill[1])}</span></div>
            <div class="stage-grid single"><div>${metaRows}</div></div>
            ${docsLink}
            ${banner}
          </div>
        </div>
        <div class="card">
          <div class="split-head"><div><h2>Case Timeline</h2><p class="sub">Chronological view of all actions, documents and updates.</p></div>
            <button class="link-btn" data-cgoto="history">View All</button></div>
          <div class="tl-strip">${strip || `<div class="empty">No events yet — initiate the follow-up to start the trail.</div>`}${nextHtml}</div>
        </div>
      </div>
      <div class="case-side">
        <div class="card"><h2>Follow-up Actions</h2><div class="case-actions">${acts.join("")}</div></div>
        <div class="card notes-card">
          <div class="split-head"><div><h2>Additional Notes</h2></div>
            <button class="btn btn-outline btn-sm" data-cact="note">${ui.expand === "note" ? "Close" : "+ Add Note"}</button></div>
          ${ui.expand === "note" ? `<div class="inline-form" style="margin:10px 0;">
            <input id="note-text" placeholder="Write a case note..."><button class="btn btn-gradient btn-sm" data-cact="note_go">Save</button></div>` : ""}
          <div class="notes-list">${notesHtml}</div>
        </div>
      </div>
    </div>`;

  const refresh = () => { state.caseUI = null; navigate("details", runId); };
  const run = async (body, okMsg) => {
    try { await caseAct(runId, body); if (okMsg) toast(okMsg, "success"); refresh(); }
    catch (e) { toast(e.message, "error"); }
  };
  $$("[data-cact]", host).forEach((b) => b.addEventListener("click", () => {
    const a = b.dataset.cact;
    if (a === "cancel") { state.caseUI = null; navigate("details", runId); }
    else if (a === "initiate") run({ action: "initiate" }, "Follow-up initiated — notice sent to the enterprise");
    else if (a === "outcome") { state.caseUI = { expand: "outcome" }; navigate("details", runId); }
    else if (a === "outcome_ok") run({ action: "record_outcome", result: "compliant" }, "Marked compliant — ready for your review");
    else if (a === "outcome_bad") run({ action: "record_outcome", result: "non_compliant" }, "Marked non-compliant — challan ready");
    else if (a === "gen_notice") run({ action: "generate_notice" }, "Notice re-sent");
    else if (a === "challan") { state.caseUI = { expand: "challan", amount: (ui.amount || "") }; navigate("details", runId); }
    else if (a === "challan_go") {
      const v = ($("#ch-amt") || {}).value || "";
      if (!v || +v <= 0) { toast("Enter a challan amount greater than zero.", "error"); return; }
      state.caseUI = { expand: "challan", amount: v };
      run({ action: "generate_challan", amount: +v }, "Challan generated");
    }
    else if (a === "legal") { state.caseUI = { expand: "legal" }; navigate("details", runId); }
    else if (a === "legal_go") run({ action: "escalate_legal" }, "Escalated to legal — notice generated");
    else if (a === "paid") { state.caseUI = { expand: "paid" }; navigate("details", runId); }
    else if (a === "paid_go") run({ action: "mark_challan_paid" }, "Challan marked paid — case closed");
    else if (a === "resolve") { state.caseUI = { expand: "resolve" }; navigate("details", runId); }
    else if (a === "resolve_go") run({ action: "resolve_case" }, "Case resolved");
    else if (a === "reopen") { state.caseUI = { expand: "reopen" }; navigate("details", runId); }
    else if (a === "reopen_go") run({ action: "reopen_case" }, "Case reopened");
    else if (a === "note") { state.caseUI = { expand: ui.expand === "note" ? null : "note" }; navigate("details", runId); }
    else if (a === "note_go") {
      const v = (($("#note-text") || {}).value || "").trim();
      if (!v) { toast("Write a note first.", "error"); return; }
      run({ action: "add_note", note: v }, "Note added");
    }
  }));
  $$("[data-cgoto]", host).forEach((b) => b.addEventListener("click", () => {
    const tab = b.dataset.cgoto;
    if (tab === "rules") { navigate("rules"); return; }
    state.detTab = tab;
    navigate("details", runId);
  }));
  $$("[data-cdoc]", host).forEach((b) => b.addEventListener("click", () => {
    state.docKind = b.dataset.cdoc;
    navigate("doc", runId);
  }));
}

function paintOverviewTab(host, runId, d, fu, r, issues, revisits) {
  const firstImg = r.images && r.images[0];
  const compFields = (r.compliance && r.compliance.fields) || {};
  const labelById = {};
  ((r.compliance && r.compliance.checks) || []).forEach((c) => { if (c.id) labelById[c.id] = c.label || c.id; });
  const officerChecks = Object.entries(compFields).filter(([, f]) => f && f.officer_verified);
  const conflicts = (r.compliance && r.compliance.conflicts) || [];
  host.innerHTML = `
    <div class="det-layout">
      <div class="card">
        ${firstImg ? `<div class="det-photo"><img src="${esc(firstImg.annotated_url)}" alt="Product photo"></div>` : ""}
        <div class="det-name">${esc(d.product)}</div>
        <div class="det-brand">${esc([d.brand, d.flavour].filter(Boolean).join(" · "))}</div>
        <div style="margin-bottom:10px; display:flex; gap:8px; flex-wrap:wrap;">${statusChip(d.status)}</div>
        <div class="det-kv"><span class="k">Inspection</span><span class="v">${esc(d.inspection_id)}</span></div>
        <div class="det-kv"><span class="k">Location</span><span class="v">${esc(d.city)}${d.lat != null ? ` (${Number(d.lat).toFixed(4)}°, ${Number(d.lng).toFixed(4)}°)` : ""}</span></div>
        <div class="det-kv"><span class="k">Official</span><span class="v">${esc(d.officer_name)}</span></div>
        <div class="det-kv"><span class="k">Date</span><span class="v">${esc(fmtDate(d.date))}</span></div>
        ${d.parent_run_id ? `<div class="det-kv"><span class="k">Re-visit of</span><span class="v"><a href="#" id="ov-parent">${esc(d.parent_run_id)}</a></span></div>` : ""}
      </div>
      <div>
        <div class="card">
          <h2>Detected Issues</h2>
          <p class="sub">${issues.length + conflicts.length ? "Declarations that failed or need review" : "No issues — all checks passed"}</p>
          <ul class="issue-list">
            ${issues.map((c) => `<li><span class="x">${I("dot", 13)}</span><span><b>${esc(c.label)}</b> — ${esc(c.reason)}</span></li>`).join("")}
            ${conflicts.map((c) => `<li><span class="x">${I("dot", 13)}</span><span><b>MRP consistency</b> — ${esc(c.message)} (${c.values.map((v) => "₹" + v).join(", ")})</span></li>`).join("")}
          </ul>
        </div>
        ${officerChecks.length ? `<div class="card">
          <h2>Officer Verification</h2>
          <p class="sub">${officerChecks.length} value${officerChecks.length === 1 ? "" : "s"} confirmed or corrected on device</p>
          <ul class="issue-list">
            ${officerChecks.map(([k, f]) => `<li><span class="v-tick">${I("check", 14)}</span><span><b>${esc(labelById[k] || k)}</b> — AI: “${esc(f.ai_value ?? "—")}” → Officer: “${esc(f.officer_value ?? "—")}”</span></li>`).join("")}
          </ul>
        </div>` : ""}
        <div class="card">
          <h2>Re-visits (${revisits.length})</h2>
          <p class="sub">Follow-up inspections linked to this case</p>
          ${revisits.length ? `<ul class="issue-list">${revisits.map((rv) => `<li><span class="x">${I("dot", 13)}</span><span><b>${esc(rv.product)}</b> · ${esc(rv.status)} · ${esc(fmtDate(rv.date))} · ${esc(rv.officer_name)} <a href="#" data-revisit="${esc(rv.run_id)}">open</a></span></li>`).join("")}</ul>`
            : `<div class="empty">No re-visits recorded yet.</div>`}
        </div>
        <div class="card">
          <h2>Previous Reports</h2>
          <p class="sub">Similar violations on record</p>
          ${(d.similar && d.similar.length)
            ? `<ul class="issue-list">${d.similar.map((s) =>
              `<li><span class="x">${I("dot", 13)}</span><span><b>${esc(s.product)}</b> flagged in ${esc(s.city)} · ${esc(fmtDate(s.date))} · ${esc(s.officer_name)}</span></li>`).join("")}</ul>`
            : `<div class="empty">No similar violations found in this region.</div>`}
        </div>
      </div>
    </div>`;
  const parent = $("#ov-parent", host);
  if (parent) parent.addEventListener("click", (e) => { e.preventDefault(); navigate("details", d.parent_run_id); });
  $$("[data-revisit]", host).forEach((a) => a.addEventListener("click", (e) => { e.preventDefault(); navigate("details", a.dataset.revisit); }));
}

function paintCaseReportTab(host, runId, d, fu, issues, revisits) {
  const latest = (revisits || [])[0];
  host.innerHTML = `<div class="card">
      <h2>Inspection Report</h2>
      <p class="sub">Printable record of the original inspection — findings, evidence and officer verification.</p>
      ${latest ? `<div class="callout">ⓘ <b>Updated inspection available</b> — re-visit on ${esc(fmtDate(latest.date))} by ${esc(latest.officer_name || "—")}: <b>${esc(latest.status || "—")}</b>${(revisits || []).length > 1 ? ` (${(revisits || []).length} re-visits total)` : ""}. <button class="link-btn" data-revisit-rep="${esc(latest.run_id)}" style="margin-left:8px;">Open Updated Report</button></div>` : ""}
      <div class="det-kv"><span class="k">Report</span><span class="v">${d.submitted ? "Submitted to supervisor" : d.report_generated ? "Generated, not yet submitted" : "Not generated yet"}</span></div>
      <div class="det-kv"><span class="k">Findings</span><span class="v">${issues.length} issue${issues.length === 1 ? "" : "s"} flagged</span></div>
      <div class="det-kv"><span class="k">Status</span><span class="v">${esc(d.status || "—")}</span></div>
      <div class="row-actions"><button class="btn btn-gradient btn-sm" id="cr-open">Open Printable Report</button></div>
    </div>`;
  $("#cr-open", host).addEventListener("click", () => { state.selectedRun = runId; navigate("report", runId); });
  const up = $("[data-revisit-rep]", host);
  if (up) up.addEventListener("click", () => { state.selectedRun = up.dataset.revisitRep; navigate("report", up.dataset.revisitRep); });
}

function paintChallanTab(host, runId, d, fu, stage) {
  const ch = fu.challan || {};
  const ready = stage === "notice" && fu.awaiting_challan;
  host.innerHTML = `<div class="card">
      <h2>Challan</h2>
      <p class="sub">${ch.number ? "Penalty raised against the enterprise" : ready ? "Re-inspection found the enterprise still non-compliant — raise the challan" : "A challan can be raised after a non-compliant re-inspection"}</p>
      ${ch.number ? `
        <div class="det-kv"><span class="k">Challan No</span><span class="v">${esc(ch.number)}</span></div>
        <div class="det-kv"><span class="k">Amount</span><span class="v"><b>${esc(inr(ch.amount))}</b></span></div>
        <div class="det-kv"><span class="k">Generated</span><span class="v">${esc(fmtDate(ch.generated_at))}</span></div>
        <div class="det-kv"><span class="k">Payment</span><span class="v">${ch.paid_at ? `Paid · ${esc(fmtDate(ch.paid_at))}` : `<b style="color:var(--danger-fg)">Unpaid</b>`}</span></div>
        <div class="row-actions">
          <button class="btn btn-outline btn-sm" id="ch-view">View Challan (PDF)</button>
          ${!ch.paid_at && stage === "challan" ? `<button class="btn btn-gradient btn-sm" id="ch-paid">Mark Paid</button>
          <button class="btn btn-outline btn-sm" id="ch-legal">Escalate to Legal</button>` : ""}
        </div>`
      : ready ? `
        <div class="inline-form"><input id="ch-amt2" type="number" min="1" step="1" placeholder="Amount in ₹">
          <button class="btn btn-gradient btn-sm" id="ch-gen">Generate Challan</button></div>`
      : `<div class="empty">No challan on this case yet.</div>`}
    </div>`;
  const go = async (body, okMsg) => {
    const dismiss = toast("Saving…", "info", 6000);
    try { await caseAct(runId, body); if (dismiss) dismiss(); if (okMsg) toast(okMsg, "success"); state.detTab = "challan"; navigate("details", runId); }
    catch (e) { if (dismiss) dismiss(); toast(e.message, "error"); }
  };
  const v = $("#ch-view", host);
  if (v) v.addEventListener("click", () => { state.docKind = "challan"; navigate("doc", runId); });
  const g = $("#ch-gen", host);
  if (g) g.addEventListener("click", () => {
    const amt = ($("#ch-amt2", host) || {}).value || "";
    if (!amt || +amt <= 0) { toast("Enter a challan amount greater than zero.", "error"); return; }
    go({ action: "generate_challan", amount: +amt }, "Challan generated");
  });
  const p = $("#ch-paid", host);
  if (p) p.addEventListener("click", () => go({ action: "mark_challan_paid" }, "Challan marked paid — case closed"));
  const l = $("#ch-legal", host);
  if (l) l.addEventListener("click", () => go({ action: "escalate_legal" }, "Escalated to legal — notice generated"));
}

function paintLegalTab(host, runId, d, fu, stage) {
  const lg = fu.legal || {}, ch = fu.challan || {};
  const canEsc = stage === "challan" && ch.number && !ch.paid_at;
  host.innerHTML = `<div class="card">
      <h2>Legal Notice</h2>
      <p class="sub">${lg.reference ? "Case escalated — legal notice issued" : canEsc ? "Challan is unpaid — escalate this case to legal" : "Legal escalation follows an unpaid challan"}</p>
      ${lg.reference ? `
        <div class="det-kv"><span class="k">Reference</span><span class="v">${esc(lg.reference)}</span></div>
        <div class="det-kv"><span class="k">Generated</span><span class="v">${esc(fmtDate(lg.generated_at))}</span></div>
        <div class="det-kv"><span class="k">Challan</span><span class="v">${esc(ch.number || "—")} · ${esc(inr(ch.amount))} · Unpaid</span></div>
        <div class="row-actions">
          <button class="btn btn-outline btn-sm" id="lg-view">View Legal Notice (PDF)</button>
          ${stage === "legal" ? `<button class="btn btn-gradient btn-sm" id="lg-resolve">Mark as Resolved</button>` : ""}
        </div>`
      : canEsc ? `
        <div class="row-actions"><button class="btn btn-gradient btn-sm" id="lg-go">Generate Legal Notice & Escalate</button></div>`
      : `<div class="empty">No legal notice on this case yet.</div>`}
    </div>`;
  const v = $("#lg-view", host);
  if (v) v.addEventListener("click", () => { state.docKind = "legal"; navigate("doc", runId); });
  const g = $("#lg-go", host);
  if (g) g.addEventListener("click", async () => {
    const dismiss = toast("Saving…", "info", 6000);
    try { await caseAct(runId, { action: "escalate_legal" }); if (dismiss) dismiss(); toast("Escalated to legal — notice generated", "success"); state.detTab = "legal"; navigate("details", runId); }
    catch (e) { if (dismiss) dismiss(); toast(e.message, "error"); }
  });
  const rs = $("#lg-resolve", host);
  if (rs) rs.addEventListener("click", async () => {
    const dismiss = toast("Saving…", "info", 6000);
    try { await caseAct(runId, { action: "resolve_case" }); if (dismiss) dismiss(); toast("Case resolved", "success"); navigate("details", runId); }
    catch (e) { if (dismiss) dismiss(); toast(e.message, "error"); }
  });
}

function paintDocsTab(host, runId, d, fu) {
  const rows = [`<div class="det-kv"><span class="k">Inspection Report</span><span class="v">Original findings & evidence</span>
    <span style="margin-left:auto;"><button class="link-btn" data-docrep="1">View</button></span></div>`];
  (fu.history || []).forEach((ev) => {
    if (!ev.doc) return;
    const label = ev.doc.type === "legal" ? "Legal Notice" : ev.doc.type.charAt(0).toUpperCase() + ev.doc.type.slice(1);
    rows.push(`<div class="det-kv"><span class="k">${esc(label)} · v${esc(String(ev.doc.version))}</span>
      <span class="v">${esc(fmtDate(ev.at))} · ${esc(ev.by_name || ev.by || "")}</span>
      <span style="margin-left:auto;"><button class="link-btn" data-cdoc2="${esc(ev.doc.type)}">View</button></span></div>`);
  });
  host.innerHTML = `<div class="card"><h2>Documents</h2>
    <p class="sub">Every generated record on this case — open any of them to print or save as PDF.</p>
    ${rows.join("")}</div>`;
  const rep = $("[data-docrep]", host);
  if (rep) rep.addEventListener("click", () => { state.selectedRun = runId; navigate("report", runId); });
  $$("[data-cdoc2]", host).forEach((b) => b.addEventListener("click", () => {
    state.docKind = b.dataset.cdoc2;
    navigate("doc", runId);
  }));
}

function paintHistoryTab(host, fu) {
  const evs = (fu.history || []).slice().reverse();
  host.innerHTML = `<div class="card"><h2>Case History</h2>
    <p class="sub">Every action on this case, newest first.</p>
    ${evs.length ? `<div class="fu-timeline">${evs.map((h) => {
      const m = TL_META[h.action] || ["dot", String(h.action || "Update").replace(/_/g, " ")];
      return `<div class="fu-ev"><span class="fu-dot"></span><span><b>${esc(m[1])}</b> · ${esc(h.by_name || h.by || "")} · ${esc(fmtDate(h.at))}${h.note ? ` — ${esc(h.note)}` : ""}</span></div>`;
    }).join("")}</div>` : `<div class="empty">No events yet.</div>`}</div>`;
}

/* Printable enforcement documents: notice, challan, legal notice */
async function vDoc(el, runId, kind) {
  kind = ["notice", "challan", "legal"].includes(kind) ? kind : "notice";
  if (!runId) {
    el.innerHTML = `<div class="card"><div class="empty">Select a case first.</div></div>`;
    return;
  }
  const seq = state.navSeq;
  const d = (await apiCached(`/api/dashboard/scans/${encodeURIComponent(runId)}`)).data;
  if (seq !== state.navSeq) return;
  if (d.error) {
    el.innerHTML = `<div class="card"><div class="empty">${esc(d.error)}</div></div>`;
    return;
  }
  const r = d.result || {};
  const fu = d.follow_up || {};
  const rec = kind === "notice" ? fu.notice : kind === "challan" ? fu.challan : fu.legal;
  const back = () => navigate("details", runId);
  if (!rec || (kind === "challan" && !rec.number) || (kind === "legal" && !rec.reference)) {
    el.innerHTML = `<button class="back-link no-print" id="doc-back">${I("arrowLeft", 14)} Back to case</button>
      <div class="card"><div class="empty">This ${esc(kind === "legal" ? "legal notice" : kind)} has not been generated yet for this case.</div></div>`;
    $("#doc-back").addEventListener("click", back);
    return;
  }
  const checks = (r.compliance && r.compliance.checks) || [];
  const issues = checks.filter((c) => c.status !== "PASS");
  const supName = (state.sup && state.sup.name) || "Supervisor";
  const titles = {
    notice: [`Notice to Enterprise`, `NOTICE-${esc(d.inspection_id || runId)} · Version ${rec.version || 1}`],
    challan: [`Challan`, `${esc(rec.number || "")} · ${esc(inr(rec.amount))}`],
    legal: [`Legal Notice`, `${esc(rec.reference || "")}`],
  };
  const due = fu.due_date ? new Date(fu.due_date).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" }) : "—";
  let body = "";
  if (kind === "notice") {
    body = `<p>To,<br><b>The Enterprise — ${esc(d.brand || "—")}</b> (Product: ${esc(d.product || "—")})</p>
      <p><b>Subject: Notice to remedy non-compliance under the Legal Metrology (Packaged Commodities) Rules, 2011.</b></p>
      <p>On ${esc(fmtDate(d.date))}, the above product was inspected at ${esc(d.city || "—")} by Officer ${esc(d.officer_name || "—")} and found <b>non-compliant</b> in ${issues.length} declaration${issues.length === 1 ? "" : "s"} listed below.</p>
      <p>You are directed to remedy the violations and confirm compliance within <b>${fu.sla_days || 7} days</b>, i.e. on or before <b>${esc(due)}</b>. Failure to comply will result in a challan being raised against the enterprise.</p>`;
  } else if (kind === "challan") {
    const payBy = (() => { try { return new Date(new Date(rec.generated_at).getTime() + 15 * 864e5).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" }); } catch (e) { return "—"; } })();
    body = `<p>Whereas Notice${fu.notice ? ` v${fu.notice.version}` : ""} dated ${esc(fmtDate((fu.notice || {}).generated_at))} was served on <b>${esc(d.brand || "—")}</b> and the enterprise remains non-compliant on re-inspection, a penalty is hereby imposed:</p>
      <table class="data"><tbody>
        <tr><th>Challan No</th><td><b>${esc(rec.number || "")}</b></td><th>Amount</th><td><b>${esc(inr(rec.amount))}</b></td></tr>
        <tr><th>Issued</th><td>${esc(fmtDate(rec.generated_at))}</td><th>Pay By</th><td><b>${esc(payBy)}</b></td></tr>
        <tr><th>Payment</th><td colspan="3">${rec.paid_at ? `Paid · ${esc(fmtDate(rec.paid_at))}` : "<b>UNPAID</b> — non-payment will lead to legal escalation"}</td></tr>
      </tbody></table>`;
  } else {
    body = `<p>Whereas Challan <b>${esc((fu.challan || {}).number || "")}</b> for <b>${esc(inr((fu.challan || {}).amount))}</b> issued on ${esc(fmtDate((fu.challan || {}).generated_at))} against <b>${esc(d.brand || "—")}</b> remains <b>unpaid</b> despite due notice, the case is hereby <b>escalated for legal proceedings</b> under the Legal Metrology Act, 2009.</p>
      <p>The enterprise is directed to respond to this notice within <b>15 days</b>, failing which prosecution will be initiated as per law.</p>`;
  }
  el.innerHTML = `
    <button class="back-link no-print" id="doc-back">${I("arrowLeft", 14)} Back to case</button>
    <div class="card print-report">
      <div class="pr-head">
        <div>
          <div class="muted">CompliScan · Legal Metrology Enforcement</div>
          <div class="pr-title">${titles[kind][0]}</div>
          <div class="pr-id">${titles[kind][1]} · Generated ${esc(fmtDate(rec.generated_at))}</div>
        </div>
        <div>${statusChip(d.status)}</div>
      </div>
      <table class="data pr-meta"><tbody>
        <tr><th>Product</th><td>${esc(d.product || "—")}</td><th>Brand</th><td>${esc(d.brand || "—")}</td></tr>
        <tr><th>Inspection ID</th><td>${esc(d.inspection_id || runId)}</td><th>Inspection Date</th><td>${esc(fmtDate(d.date))}</td></tr>
        <tr><th>Location</th><td>${esc(d.city || "—")}</td><th>Inspecting Officer</th><td>${esc(d.officer_name || "—")}</td></tr>
      </tbody></table>
      <div class="pr-disc">${body}</div>
      <h2>Recorded Violations</h2>
      <table class="data">
        <thead><tr><th>Declaration</th><th>Status</th><th>Detail</th></tr></thead>
        <tbody>${issues.map((c) => `<tr><td><b>${esc(c.label)}</b></td><td>${esc(c.status)}</td><td>${esc(c.reason || "—")}</td></tr>`).join("") || `<tr><td colspan="3"><div class="empty">No violations recorded.</div></td></tr>`}</tbody>
      </table>
      <table class="data pr-meta" style="margin-top:16px;"><tbody>
        <tr><th>Inspecting Officer</th><td>${esc(d.officer_name || "—")}</td><th>Supervisor</th><td>${esc(supName)}</td></tr>
        <tr><th>Officer Signature</th><td style="height:44px;"></td><th>Supervisor Signature</th><td></td></tr>
      </tbody></table>
      <p class="muted pr-disc">System-generated enforcement record. Verify thresholds, amounts and legal references against the current official rules before enforcement use.</p>
      <div class="row-actions no-print">
        <button class="btn btn-gradient btn-sm" id="doc-print">Print / Save as PDF</button>
      </div>
    </div>`;
  $("#doc-back").addEventListener("click", back);
  $("#doc-print").addEventListener("click", () => window.print());
}

async function vReport(el, runId) {
  if (!runId) {
    el.innerHTML = `<div class="card"><div class="empty">${t("Select a report first.")}</div></div>`;
    return;
  }
  const seq = state.navSeq;
  const d = (await apiCached(`/api/dashboard/scans/${encodeURIComponent(runId)}`)).data;
  if (seq !== state.navSeq) return;
  if (d.error) {
    el.innerHTML = `<div class="card"><div class="empty">${esc(d.error)}</div></div>`;
    return;
  }
  const r = d.result || {};
  const comp = r.compliance || {};
  const checks = comp.checks || [];
  const fields = comp.fields || {};
  const images = r.images || [];
  const fu = d.follow_up || { status: "NONE" };
  const verified = Object.entries(fields).filter(([, f]) => f && f.officer_verified);
  const failChecks = checks.filter((c) => c.status !== "PASS");
  const conflicts = comp.conflicts || [];
  el.innerHTML = `
    <button class="back-link no-print" id="rep-back">${I("arrowLeft", 14)} Back to details</button>
    <div class="card print-report">
      <div class="pr-head">
        <div>
          <div class="pr-title">Legal Metrology Inspection Report</div>
          <div class="pr-id">${esc(d.inspection_id || "")} · ${esc(fmtDate(d.date))}</div>
        </div>
        <div>${statusChip(d.status)}</div>
      </div>
      <table class="data pr-meta">
        <tbody>
          <tr><th>Product</th><td>${esc(d.product || "—")}</td><th>Brand</th><td>${esc(d.brand || "—")}</td></tr>
          <tr><th>Location</th><td>${esc(d.city || "—")}${d.lat != null ? ` (${Number(d.lat).toFixed(4)}°, ${Number(d.lng).toFixed(4)}°)` : ""}</td><th>Official</th><td>${esc(d.officer_name || "—")}</td></tr>
          <tr><th>Follow-up</th><td>${esc((fu.status || "NONE").toLowerCase())}${fu.priority ? ` · ${esc(fu.priority)}` : ""}</td><th>Report</th><td>${d.submitted ? "Submitted" : d.report_generated ? "Generated" : "Not generated"}</td></tr>
        </tbody>
      </table>
      <p class="sub">Screening version ${esc(comp.rule_set_id || "legacy")} · Revision ${esc(String(r.revision || 0))}</p>
      <h2>Findings</h2>
      <table class="data">
        <thead><tr><th>Declaration</th><th>Rule</th><th>Status</th><th>AI value</th><th>Officer value</th></tr></thead>
        <tbody>
          ${checks.map((c) => {
            const f = c.field || {};
            return `<tr><td><b>${esc(c.label)}</b></td><td class="rule-ref-cell">${esc(ruleRefOf(c.id) || "—")}</td><td>${esc(c.status)}</td>
              <td>${esc((f.officer_verified ? f.ai_value : f.value) ?? "—")}</td>
              <td>${f.officer_verified ? esc(f.officer_value ?? "—") : `<span class="muted">—</span>`}</td></tr>`;
          }).join("") || `<tr><td colspan="5"><div class="empty">No checks recorded.</div></td></tr>`}
        </tbody>
      </table>
      ${(failChecks.length || conflicts.length) ? `
        <h2>Findings requiring review or recapture</h2>
        <ol class="pr-vio">
          ${failChecks.map((c) => `<li><b>${esc(c.label)}</b> <span class="vio-rule">${esc(ruleRefOf(c.id) ? `(${ruleRefOf(c.id)})` : "")}</span> — ${esc(c.reason || "Declaration non-compliant.")}</li>`).join("")}
          ${conflicts.map((cf) => `<li><b>MRP consistency</b> <span class="vio-rule">(Rule 6(1)(e))</span> — ${esc(cf.message || "Conflicting MRP values")} (${(cf.values || []).map((v) => "₹" + v).join(", ")})</li>`).join("")}
        </ol>` : ""}
      ${images.length ? `
        <h2>Visual Evidence (OCR-annotated labels)</h2>
        <p class="sub">Highlighted regions correspond to the declarations above.</p>
        <div class="pr-evidence">
          ${images.slice(0, 3).map((im, i) => `<figure class="pr-fig">
            <img src="${esc(im.annotated_url || im.original_url || "")}" alt="Evidence image ${i + 1}">
            <figcaption>${esc(im.filename || `Image ${i + 1}`)}${im.quality && im.quality.decision ? ` · ${esc(im.quality.decision)}` : ""}</figcaption>
          </figure>`).join("")}
        </div>` : ""}
      ${verified.length ? `<p class="sub">Officer corrections are shown alongside the original readings. Verify the evidence before taking action.</p>` : ""}
      ${(r.disclaimer || r.legal_notice) ? `<p class="muted pr-disc">${esc(r.disclaimer || "")} ${esc(r.legal_notice || "")}</p>` : ""}
      <div class="row-actions no-print">
        <button class="btn btn-gradient btn-sm" id="rep-print">${I("doc", 14)} Print / Save as PDF</button>
        <button class="btn btn-outline btn-sm" id="rep-json">${I("download", 14)} Download JSON</button>
      </div>
    </div>`;
  $("#rep-back").addEventListener("click", () => navigate("details", runId));
  $("#rep-print").addEventListener("click", () => window.print());
  $("#rep-json").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(d, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${d.inspection_id || runId}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  });
}

async function vProducts(el) {
  const seq = state.navSeq;
  const data = (await apiCached("/api/dashboard/scans?limit=500")).data;
  if (seq !== state.navSeq) return;
  const scans = data.scans || [];
  const brandsAll = [...new Set(scans.map((s) => s.brand).filter(Boolean))].sort();
  const catsAll = [...new Set(scans.map((s) => productCategory(s.product)))].sort();
  el.innerHTML = `
    <div class="card page-fill">
      <div class="split-head"><div><h2>Product history</h2><p class="sub">Grouped by name, brand and flavour across the latest 500 inspections.</p></div></div>
      <div class="toolbar prod-tools">
        <input class="search" id="prod-search" placeholder="Search product, brand or flavour…" value="${esc(state.prodSearch)}" autocomplete="off">
        <div class="cdrop" id="pf-brand"></div>
        <div class="cdrop" id="pf-cat"></div>
        <div class="cdrop" id="pf-viol"></div>
        <div class="cdrop" id="prod-sort"></div>
      </div>
      <div class="grow" style="overflow-x:auto;"><table class="data prod-table">
        <thead><tr><th>S.No</th><th>Product</th><th>Brand</th><th>Category</th><th>Scans</th><th>Violations</th><th>Violation Rate</th><th>Last Scanned</th><th>Status</th><th>History</th></tr></thead>
        <tbody id="prod-tbody"></tbody>
      </table></div>
      <div class="pager" id="prod-pages"></div>
    </div>`;
  state.prodPer = fitPer(el.querySelector("table.prod-table"), 62, 170);
  paintProducts(el, scans);
  requestAnimationFrame(() => {
    if (seq !== state.navSeq) return;
    const better = refinePer(el, 62);
    if (better && better !== state.prodPer) { state.prodPer = better; paintProducts(el, scans); }
  });
}

/* ================= rules reference (PCR 2011) ================= */
const ruleUI = { filter: "all", query: "" };
const VERIFY_LABEL = { direct: "Direct OCR", assisted: "Assisted", guard: "Guard logic", none: "Not via photos" };

async function vRules(el) {
  const catalog = window.PCR_RULES_CATALOG || [];
  const counts = { direct: 0, assisted: 0, guard: 0, none: 0 };
  catalog.forEach((c) => (c.rules || []).forEach((r) => { if (counts[r.verify] != null) counts[r.verify] += 1; }));
  const total = counts.direct + counts.assisted + counts.guard + counts.none;
  el.innerHTML = `
    <div class="card">
      <h2>Packaged Commodities Rules, 2011 — reference</h2>
      <p class="sub">Which checks the OCR engine performs and which need physical inspection. Reference only — verify against the current official text before enforcement.</p>
      <div class="stat-row rules-stats">
        <div class="stat green"><b>${counts.direct}</b><span>Direct OCR</span></div>
        <div class="stat red"><b>${counts.assisted}</b><span>Assisted</span></div>
        <div class="stat blue"><b>${counts.guard}</b><span>Guard logic</span></div>
        <div class="stat plain"><b>${counts.none}</b><span>Not via photos</span></div>
      </div>
      <div class="toolbar">
        <div class="chip-row" id="rules-filters">
          ${[["all", "All"], ["direct", "Direct OCR"], ["assisted", "Assisted"], ["guard", "Guard logic"], ["none", "Not via photos"]].map(([f, l]) =>
            `<button class="f-chip${ruleUI.filter === f ? " active" : ""}" data-rf="${f}">${l}</button>`).join("")}
        </div>
        <input class="search" id="rules-search" placeholder="Search rules…" value="${esc(ruleUI.query)}" autocomplete="off">
      </div>
      <div class="muted">${total} rules across ${catalog.length} categories · engine checks: manufacturer, address, product_name, net_quantity, mrp (+MRP conflict), date, consumer_care, conditional country_of_origin, readability</div>
    </div>
    <div id="rules-cats"></div>`;
  const paint = () => paintRulesCats($("#rules-cats"));
  $$("#rules-filters .f-chip", el).forEach((c) => c.addEventListener("click", () => {
    ruleUI.filter = c.dataset.rf;
    $$("#rules-filters .f-chip", el).forEach((x) => x.classList.toggle("active", x === c));
    paint();
  }));
  const search = $("#rules-search", el);
  let deb = null;
  search.addEventListener("input", () => {
    clearTimeout(deb);
    deb = setTimeout(() => { ruleUI.query = search.value; paint(); }, 300);
  });
  paint();
}

function paintRulesCats(host) {
  if (!host) return;
  const catalog = window.PCR_RULES_CATALOG || [];
  const q = (ruleUI.query || "").trim().toLowerCase();
  const f = ruleUI.filter || "all";
  host.innerHTML = catalog.map((cat, ci) => {
    const rules = (cat.rules || []).filter((r) => {
      if (f !== "all" && r.verify !== f) return false;
      if (q && !`${r.ref} ${r.title} ${r.sub} ${r.desc}`.toLowerCase().includes(q)) return false;
      return true;
    });
    if (!rules.length) return "";
    const boxes = rules.map((r) => `
      <div class="rule-box">
        <div class="rule-head">
          <div>
            <div class="rule-ref">${esc(r.ref)}</div>
            <div class="rule-title">${esc(r.title)}</div>
          </div>
          <span class="v-badge ${esc(r.verify)}">${esc(VERIFY_LABEL[r.verify] || r.verify)}</span>
        </div>
        <div class="rule-sub">${esc(r.sub)}</div>
        <p class="rule-desc">${esc(r.desc)}</p>
        ${r.code ? `<div class="rule-code">Engine check: <code>${esc(r.code)}</code></div>` : `<div class="rule-code none">No engine check — officer / physical procedure</div>`}
      </div>`).join("");
    return `
      <details class="rules-cat" ${ci === 0 && !q && f === "all" ? "open" : q ? "open" : ""}>
        <summary>
          <span class="cat-title">${esc(cat.title)}</span>
          <span class="cat-ref">${esc(cat.ref)}</span>
          <span class="count">${rules.length} rule${rules.length === 1 ? "" : "s"}</span>
        </summary>
        <p class="sub cat-intro">${esc(cat.intro)}</p>
        <div class="rule-grid">${boxes}</div>
      </details>`;
  }).join("") || `<div class="card"><div class="empty">No rules match this filter.</div></div>`;
}

async function vMap(el) {
  const seq = state.navSeq;
  const [pinsR, anaR, offR] = await Promise.all([
    apiCached("/api/dashboard/map-pins"),
    apiCached("/api/dashboard/map-analytics?days=" + state.mapDays),
    apiCached("/api/dashboard/officers"),
  ]);
  if (seq !== state.navSeq) return;
  const pins = pinsR.data.pins || [];
  const cities = anaR.data.cities || [];
  const officers = (offR.data.officers || []).map(normalizeOfficer);

  el.innerHTML = `
    <div class="card">
      <div class="split-head">
        <div><h2>${t("Live Violation Map")}</h2>
          <p class="sub">${pins.length ? `${pins.length} ${t("GPS-tagged scans")} · ${t("heat follows the selected overlay")}` : t(CLOUD_APP ? "Location capture is off for cloud inspections." : "No GPS-tagged scans yet — allow location on the officer device")}</p></div>
        <div class="heat-toggle">
          <span class="heat-cap">${t("Heatmap")}</span>
          <span class="heat-pill-group">
            <button class="heat-pill${_mapMode === "off" ? " active" : ""}" data-heat="off" type="button">${t("Off")}</button>
            <button class="heat-pill${_mapMode !== "off" ? " active" : ""}" data-heat="severity" type="button">${t("Severity")}</button>
          </span>
        </div>
      </div>
      <div id="real-map" style="border-radius:14px; overflow:hidden; border:1px solid var(--border-soft);"></div>
      <div class="legend" style="margin-top:12px;"><span><i style="background:#ef4444"></i>${t("Violation")}</span><span><i style="background:#eab308"></i>${t("Review")}</span><span><i style="background:#22c55e"></i>${t("Compliant")}</span></div>
    </div>
    <div class="grid-2 grid-2-wrap">
      <div class="card">
        <h2>${t("Hot & Cold Zones")}</h2>
        <p class="sub">${t("Scan volume vs violation rate per city · bubble size = violations · click a bubble to fly the map there")}</p>
        <div class="chart-box" id="ch-map-scatter"></div>
      </div>
      <div class="card">
        <h2>${t("Enforcement Pressure by City")}</h2>
        <p class="sub">${t("Open follow-ups and escalated cases vs compliance rate · from the live database")}</p>
        <div class="chart-box" id="ch-map-pressure"></div>
      </div>
      <div class="card">
        <h2>${t("Flag-Type Severity Index")}</h2>
        <p class="sub">${t("Failing declarations per 100 scans by city — the exact rule types driving each hot zone")}</p>
        <div class="chart-box" id="ch-map-flags"></div>
      </div>
      <div class="card">
        <h2>${t("Officer Activity by Region")}</h2>
        <p class="sub">${t("Active officers per city vs open enforcement actions")}</p>
        <div class="chart-box" id="ch-map-officers"></div>
      </div>
    </div>`;

  setTimeout(() => renderRealMap("real-map", pins), 0);

  $$("[data-heat]", el).forEach((b) => b.addEventListener("click", () => {
    _mapMode = b.dataset.heat;
    $$("[data-heat]", el).forEach((x) => x.classList.toggle("active", x === b));
    updateMapOverlays();
  }));

  paintMapCharts(cities, officers, pins);
}

function paintMapCharts(cities, officers, pins) {
  const names = cities.map((c) => dval(c.city));
  const chart = mountChart("ch-map-scatter", {
    grid: { left: 8, right: 20, top: 16, bottom: 30, containLabel: true },
    tooltip: { trigger: "item", formatter: (p) => `${p.data[3]}<br/>${p.data[0]} ${t("scans")} · ${p.data[1]}% ${t("violation rate")}<br/>${p.data[2]} ${t("flagged")}` },
    xAxis: { type: "value", name: t("Scans"), nameLocation: "middle", nameGap: 22, splitLine: { lineStyle: { color: "#eef1f5" } } },
    yAxis: { type: "value", name: t("Violation rate") + " %", splitLine: { lineStyle: { color: "#eef1f5" } } },
    dataZoom: [{ type: "inside" }, { type: "slider", height: 16, bottom: 6 }],
    series: [{
      type: "scatter",
      symbolSize: (d) => Math.max(10, Math.min(46, 10 + d[2] * 2.4)),
      itemStyle: { color: (p) => p.data[1] >= 30 ? "#ef4444" : p.data[1] >= 15 ? "#eab308" : "#22c55e", opacity: 0.85, borderColor: "#fff", borderWidth: 1 },
      label: { show: true, formatter: (p) => p.data[3], position: "top", fontSize: 9, color: "#6b7787" },
      data: cities.map((c) => [c.scans, c.rate, c.violations, dval(c.city)]),
    }],
    animation: false,
  });
  if (chart) chart.on("click", (p) => {
    const city = p.data && p.data[3];
    const group = (pins || []).filter((x) => dval(x.city) === city);
    if (!_leafletMap || !group.length) return;
    const bs = group.map((x) => [x.lat, x.lng]);
    if (bs.length > 1) _leafletMap.fitBounds(bs, { padding: [40, 40], maxZoom: 11 });
    else _leafletMap.setView(bs[0], 11);
  });
  mountChart("ch-map-pressure", {
    grid: { left: 8, right: 8, top: 30, bottom: 8, containLabel: true },
    tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
    legend: { top: 0, textStyle: { fontSize: 11 }, data: [t("Follow-ups"), t("Escalated"), t("Compliance Rate")] },
    xAxis: { type: "category", data: names.slice(0, 12), axisLabel: { fontSize: 9.5, rotate: 22 } },
    yAxis: [
      { type: "value", splitLine: { lineStyle: { color: "#eef1f5" } } },
      { type: "value", max: 100, splitLine: { show: false }, axisLabel: { formatter: "{value}%" } },
    ],
    series: [
      { name: t("Follow-ups"), type: "bar", data: cities.slice(0, 12).map((c) => c.open_followups), itemStyle: { color: "#eab308", borderRadius: [4, 4, 0, 0] }, barWidth: "34%" },
      { name: t("Escalated"), type: "bar", data: cities.slice(0, 12).map((c) => c.escalated), itemStyle: { color: "#ef4444", borderRadius: [4, 4, 0, 0] }, barWidth: "34%" },
      { name: t("Compliance Rate"), type: "line", yAxisIndex: 1, smooth: true, symbolSize: 6, data: cities.slice(0, 12).map((c) => 100 - c.rate), lineStyle: { width: 2.5, color: "#1c9a4f" }, itemStyle: { color: "#1c9a4f", borderColor: "#fff", borderWidth: 1.5 } },
    ],
    animation: false,
  });
  const flagIds = Object.keys(FLAG_LABELS);
  const topCities = cities.slice(0, 8);
  mountChart("ch-map-flags", {
    grid: { left: 8, right: 12, top: 34, bottom: 30, containLabel: true },
    tooltip: { position: "top", formatter: (p) => `${dval((topCities[p.data[1]] || {}).city || "")}<br/>${t(flagIds[p.data[0]] || "")} · ${p.data[2]} ${p.data[2] === 1 ? t("flag") : t("flags")}` },
    xAxis: { type: "category", data: flagIds.map((f) => t(FLAG_LABELS[f])), axisLabel: { fontSize: 9.5, rotate: 28 }, splitArea: { show: true } },
    yAxis: { type: "category", data: topCities.map((c) => dval(c.city)), axisLabel: { fontSize: 10 }, splitArea: { show: true } },
    visualMap: { show: false, min: 0, max: 10, inRange: { color: ["#eef4fb", "#bcd7f5", "#77a8ec", "#eab308", "#e35555"] } },
    series: [{
      type: "heatmap", itemStyle: { borderRadius: 3 },
      label: { show: true, fontSize: 9, formatter: (p) => p.data[2] || "" },
      data: topCities.flatMap((c, ci) => flagIds.map((f, fi) => [fi, ci, ((c.flags || {})[f] || 0)])),
    }],
    animation: false,
  });
  mountChart("ch-map-officers", {
    grid: { left: 8, right: 8, top: 30, bottom: 8, containLabel: true },
    tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
    legend: { top: 0, textStyle: { fontSize: 11 }, data: [t("Officers"), t("Open cases"), t("Violations")] },
    xAxis: { type: "category", data: names.slice(0, 10), axisLabel: { fontSize: 9.5, rotate: 22 } },
    yAxis: { type: "value", splitLine: { lineStyle: { color: "#eef1f5" } } },
    series: [
      { name: t("Officers"), type: "bar", data: cities.slice(0, 10).map((c) => officers.filter((o) => o.city === c.city).length), itemStyle: { color: "#93a0b0", borderRadius: [4, 4, 0, 0] }, barWidth: "26%" },
      { name: t("Open cases"), type: "bar", data: cities.slice(0, 10).map((c) => c.open_followups), itemStyle: { color: "#2f8bf0", borderRadius: [4, 4, 0, 0] }, barWidth: "26%" },
      { name: t("Violations"), type: "bar", data: cities.slice(0, 10).map((c) => c.violations), itemStyle: { color: "#e35555", borderRadius: [4, 4, 0, 0] }, barWidth: "26%" },
    ],
    animation: false,
  });
}

/* ================= team management (live officers) ================= */
function normalizeOfficer(o) {
  const role = String(o.team_role || o.role || "Inspector").trim().toLowerCase() === "supervisor" ? "Supervisor" : "Inspector";
  let st = String(o.status || "Active").trim();
  const low = st.toLowerCase();
  st = low === "on leave" || low === "on_leave" || low === "on-leave" ? "On Leave"
    : low === "suspended" ? "Suspended"
    : low === "pending" ? "Pending" : "Active";
  const rawCity = String(o.city || "").trim();
  const rawDept = String(o.dept || "").trim();
  const city = rawCity || (rawDept && rawDept !== "Legal Metrology Department" ? rawDept : "Unknown");
  return {
    id: String(o.id || ""),
    name: String(o.name || o.id || ""),
    email: String(o.email || ""),
    phone: String(o.phone || ""),
    team_role: role,
    city,
    status: st,
    reporting_to: String(o.reporting_to || ""),
    scans: Number(o.scans ?? o.scans_count ?? 0),
    violations: Number(o.violations || 0),
  };
}

function teamInitials(name) {
  const parts = String(name || "?").trim().split(/\s+/).filter(Boolean);
  return (((parts[0] || "?")[0] || "") + (((parts[1] || "")[0] || ""))).toUpperCase();
}

function teamRolePill(role) {
  const cls = role === "Supervisor" ? "sup" : "insp";
  return `<span class="role-pill ${cls}">${esc(role)}</span>`;
}

function teamStatusPill(status) {
  const cls = status === "Active" ? "active" : status === "On Leave" ? "leave" : status === "Suspended" ? "susp" : "pend";
  const dot = status === "Active" ? "●" : status === "On Leave" ? "◐" : status === "Suspended" ? "●" : "◷";
  return `<span class="team-status ${cls}">${dot} ${esc(status)}</span>`;
}

function teamFiltered(all) {
  const tm = state.team;
  const q = (tm.q || "").trim().toLowerCase();
  return all.filter((o) => {
    if (tm.cities && tm.cities.length && !tm.cities.includes(o.city)) return false;
    if (tm.role !== "all" && o.team_role !== tm.role) return false;
    if (tm.status !== "all" && o.status !== tm.status) return false;
    if (q && !`${o.name} ${o.id} ${o.email} ${o.phone} ${o.city}`.toLowerCase().includes(q)) return false;
    return true;
  }).sort((a, b) => a.city.localeCompare(b.city) || a.name.localeCompare(b.name));
}

async function vTeam(el, seq) {
  const data = (await apiCached("/api/dashboard/officers")).data;
  if (seq !== state.navSeq) return;
  state._teamCache = (data.officers || []).map(normalizeOfficer);
  if (!state.team) state.team = { q: "", cities: [], role: "all", status: "all", page: 1, per: 12, expanded: [], collapsed: [], filtersOpen: true, drawer: false, editing: null };
  const tm = state.team;
  if (!Array.isArray(tm.cities)) tm.cities = [];
  if (!Array.isArray(tm.expanded)) tm.expanded = [];
  if (!Array.isArray(tm.collapsed)) tm.collapsed = [];
  paintTeam(el);
}

function paintTeam(el) {
  const tm = state.team;
  const all = (state._teamCache || []).map(normalizeOfficer);
  const filtered = teamFiltered(all);
  const total = all.length;
  const cities = [...new Set(all.map((o) => o.city))].sort();
  const active = all.filter((o) => o.status === "Active").length;
  const pending = all.filter((o) => o.status === "Pending").length;
  const activePct = total ? Math.round((100 * active) / total) : 0;
  const filterCount = ((tm.cities || []).length ? 1 : 0) + (tm.role !== "all" ? 1 : 0) + (tm.status !== "all" ? 1 : 0) + (tm.q.trim() ? 1 : 0);

  const per = tm.per || 12;
  const pages = Math.max(1, Math.ceil(filtered.length / per));
  tm.page = Math.min(Math.max(1, tm.page), pages);
  const start = (tm.page - 1) * per;
  const slice = filtered.slice(start, start + per);

  // City totals across the whole filtered set (headers stay truthful per page).
  const cityTotals = {};
  filtered.forEach((o) => { cityTotals[o.city] = (cityTotals[o.city] || 0) + 1; });
  const citySeenBefore = {};
  filtered.slice(0, start).forEach((o) => { citySeenBefore[o.city] = (citySeenBefore[o.city] || 0) + 1; });

  const groups = [];
  slice.forEach((o) => {
    if (!groups.length || groups[groups.length - 1].city !== o.city) groups.push({ city: o.city, rows: [] });
    groups[groups.length - 1].rows.push(o);
  });

  const end = Math.min(filtered.length, start + per);
  const collapsed = tm.collapsed || [];
  const expanded = tm.expanded || [];

  el.innerHTML = `
    <div class="team-kpis">
      <div class="team-kpi"><span class="team-kpi-ic blue">${I("user")}</span><div><span class="team-kpi-label">Total Officers</span><b>${total}</b><span class="team-kpi-sub">across ${cities.length} ${cities.length === 1 ? "city" : "cities"}</span></div></div>
      <div class="team-kpi"><span class="team-kpi-ic green">${I("pin")}</span><div><span class="team-kpi-label">Cities</span><b>${cities.length}</b><span class="team-kpi-sub">${cities.length ? "All cities active" : "No cities yet"}</span></div></div>
      <div class="team-kpi"><span class="team-kpi-ic shield">${I("shield")}</span><div><span class="team-kpi-label">Active Officers</span><b>${active}</b><span class="team-kpi-sub">${activePct}% of total</span></div></div>
      <div class="team-kpi"><span class="team-kpi-ic amber">${I("clock")}</span><div><span class="team-kpi-label">Pending accounts</span><b>${pending}</b><span class="team-kpi-sub">Pending status</span></div></div>
    </div>
    <div class="card team-toolbar-card">
      <div class="toolbar team-toolbar">
        <input class="search team-search" id="team-search" placeholder="Search by name, ID, email, phone, or city…" value="${esc(tm.q)}" autocomplete="off">
        <span class="team-filter-set"${tm.filtersOpen ? "" : ' style="display:none;"'}>
          <span class="cdrop" id="tf-city"></span>
          <span class="cdrop" id="tf-role"></span>
          <span class="cdrop" id="tf-status"></span>
          <button class="link-btn ghost" id="team-clear">Clear All</button>
        </span>
        <span class="team-tools">
          <button class="btn btn-outline btn-sm" id="team-filter-btn">${I("funnel", 13)} Filters${filterCount ? ` · ${filterCount}` : ""}</button>
          <button class="btn btn-outline btn-sm" id="team-refresh" title="Reload from database">Refresh</button>
          <button class="btn btn-gradient btn-sm" id="team-add">＋ Add Officer</button>
        </span>
      </div>
    </div>
    <div id="team-groups">
      ${groups.map((g) => {
        const isCollapsed = collapsed.includes(g.city);
        const isExpanded = expanded.includes(g.city);
        const shown = isCollapsed ? [] : (isExpanded ? g.rows : g.rows.slice(0, 4));
        const before = citySeenBefore[g.city] || 0;
        const remaining = (cityTotals[g.city] || 0) - before - shown.length;
        return `
        <div class="card team-city">
          <button class="team-city-head" data-cityhead="${esc(g.city)}">
            <span class="team-pin">${I("pin", 15)}</span><b>${esc(g.city)}</b>
            <span class="count">${cityTotals[g.city]} officer${cityTotals[g.city] === 1 ? "" : "s"}</span>
            <span class="team-chev${isCollapsed ? " closed" : ""}">${I("chevron", 14)}</span>
          </button>
          ${isCollapsed ? "" : `
          <div style="overflow-x:auto;"><table class="data team-table">
            <colgroup><col class="c-user"><col class="c-role"><col class="c-id"><col class="c-contact"><col class="c-status"><col class="c-act"></colgroup>
            <thead><tr><th>Name</th><th>Role</th><th>ID</th><th>Contact</th><th>Status</th><th></th></tr></thead>
            <tbody>
              ${shown.map((o) => `
              <tr>
                <td><div class="team-user"><span class="avatar">${esc(teamInitials(o.name))}</span><b>${esc(o.name)}</b></div></td>
                <td>${teamRolePill(o.team_role)}</td>
                <td class="muted">${esc(o.id)}</td>
                <td>${o.phone ? `<span class="team-phone">${I("phone", 13)} ${esc(o.phone.startsWith("+") ? o.phone : "+91 " + o.phone)}</span>` : `<span class="muted">—</span>`}</td>
                <td>${teamStatusPill(o.status)}</td>
                <td class="actions-cell"><button class="kebab" data-kebab="${esc(o.id)}" aria-label="Officer actions">•••</button></td>
              </tr>`).join("") || `<tr><td colspan="6"><div class="empty">No officers in this group.</div></td></tr>`}
            </tbody>
          </table></div>
          ${remaining > 0 ? `<button class="team-more" data-more="${esc(g.city)}">+${remaining} more officer${remaining === 1 ? "" : "s"} <span>›</span></button>` : ""}
          `}
        </div>`;
      }).join("") || `<div class="card"><div class="empty">No officers match these filters. <button class="link-btn" id="team-empty-clear">Clear filters</button></div></div>`}
    </div>
    <div class="team-foot">
      <span class="muted">Showing ${filtered.length ? `${start + 1}–${end}` : "0"} of ${filtered.length} officer${filtered.length === 1 ? "" : "s"}${filtered.length !== all.length ? ` (filtered from ${all.length})` : ""}</span>
      <div class="pager" id="team-pages"></div>
    </div>`;

  // pager
  const pg = $("#team-pages", el);
  if (pg) {
    const pagesTotal = Math.max(1, Math.ceil(filtered.length / per));
    pg.innerHTML = pagerHTML(tm.page, pagesTotal);
    wirePager(pg, (v) => {
      tm.page = v === "prev" ? tm.page - 1 : v === "next" ? tm.page + 1 : +v;
      paintTeam(el);
    });
  }

  // search (debounced, keeps focus)
  const search = $("#team-search", el);
  let deb = null;
  search.addEventListener("input", () => {
    clearTimeout(deb);
    deb = setTimeout(() => {
      tm.q = search.value;
      tm.page = 1;
      paintTeam(el);
      const back = $("#team-search", el);
      if (back) { back.focus({ preventScroll: true }); back.setSelectionRange(back.value.length, back.value.length); }
    }, 350);
  });

  // dropdown filters — same custom UI as Reports / Products.
  // City is multi-select: changes apply once when the panel closes, so the
  // list never re-renders on each individual checkbox toggle.
  mountMultiDrop($("#tf-city", el), {
    values: tm.cities || [],
    options: cities,
    allLabel: "All Cities",
    prefix: "Cities",
    onApply: (v) => { tm.cities = v; tm.page = 1; paintTeam(el); },
  });
  mountSingleDrop($("#tf-role", el), {
    value: tm.role,
    options: [{ value: "all", label: "All Roles" }, { value: "Inspector", label: "Inspector" }, { value: "Supervisor", label: "Supervisor" }],
    onPick: (v) => { tm.role = v; tm.page = 1; paintTeam(el); },
  });
  mountSingleDrop($("#tf-status", el), {
    value: tm.status,
    options: [{ value: "all", label: "All Statuses" }, { value: "Active", label: "Active" }, { value: "On Leave", label: "On Leave" }, { value: "Suspended", label: "Suspended" }, { value: "Pending", label: "Pending" }],
    onPick: (v) => { tm.status = v; tm.page = 1; paintTeam(el); },
  });

  const clearAll = () => { tm.q = ""; tm.cities = []; tm.role = "all"; tm.status = "all"; tm.page = 1; tm.expanded = []; paintTeam(el); };
  $("#team-clear", el)?.addEventListener("click", clearAll);
  $("#team-empty-clear", el)?.addEventListener("click", clearAll);
  // Toggle the filter row in place — no repaint, no reset of scrolled position.
  $("#team-filter-btn", el)?.addEventListener("click", () => {
    tm.filtersOpen = !tm.filtersOpen;
    const set = $(".team-filter-set", el);
    if (set) set.style.display = tm.filtersOpen ? "" : "none";
    closeAllDrops(null);
  });
  $("#team-refresh", el)?.addEventListener("click", () => { invalidate("/api/dashboard/officers"); navigate("team", null, { force: true }); });
  $("#team-add", el)?.addEventListener("click", () => openDrawer(el, null));

  // city collapse + "+N more"
  $$("[data-cityhead]", el).forEach((b) => b.addEventListener("click", () => {
    const c = b.dataset.cityhead;
    tm.collapsed = tm.collapsed || [];
    tm.collapsed = tm.collapsed.includes(c) ? tm.collapsed.filter((x) => x !== c) : [...tm.collapsed, c];
    paintTeam(el);
  }));
  $$("[data-more]", el).forEach((b) => b.addEventListener("click", () => {
    const c = b.dataset.more;
    tm.expanded = tm.expanded || [];
    const g = groups.find((x) => x.city === c);
    if (!tm.expanded.includes(c) && g && g.rows.length > 4) {
      tm.expanded.push(c);
      paintTeam(el);
    } else if (tm.page < pages) {
      tm.page += 1;
      paintTeam(el);
    }
  }));

  // kebab row menus — rendered in a body-level portal so they're never clipped
  // by the fixed-width table columns or the #view rise transform.
  if (!document.getElementById("kebab-menu")) {
    const km = document.createElement("div");
    km.id = "kebab-menu";
    km.className = "kebab-menu portal";
    km.addEventListener("click", (ev) => {
      ev.stopPropagation();
      const editBtn = ev.target.closest("[data-edit]");
      const actBtn = ev.target.closest("[data-act]");
      const rmBtn = ev.target.closest("[data-remove]");
      closeKebabMenu();
      if (editBtn) {
        const o = (state._teamCache || []).find((x) => x.id === editBtn.dataset.edit);
        if (o) openDrawer($("#view"), o.id);
        return;
      }
      if (actBtn) {
        (async () => {
          try {
            const res = await fetch(`/api/dashboard/officers/${encodeURIComponent(actBtn.dataset.id)}`, {
              method: "PATCH", headers: { "Content-Type": "application/json", ...authHeader() },
              body: JSON.stringify({ status: actBtn.dataset.act }),
            });
            if (!res.ok) throw new Error("update failed");
            const fresh = await api("/api/dashboard/officers");
            state._teamCache = (fresh.officers || []).map(normalizeOfficer);
            paintTeam($("#view"));
          } catch (e2) { /* keep list on failure */ }
        })();
        return;
      }
      if (rmBtn) {
        (async () => {
          const ok = await confirmToast(`Remove ${rmBtn.dataset.remove}? Their past scans stay on record.`, { title: "Remove officer", okLabel: "Remove", danger: true });
          if (!ok) return;
          await api(`/api/dashboard/officers/${encodeURIComponent(rmBtn.dataset.remove)}`, { method: "DELETE" });
          toast("Officer removed", "success");
          const fresh = await api("/api/dashboard/officers");
          state._teamCache = (fresh.officers || []).map(normalizeOfficer);
          paintTeam($("#view"));
        })();
      }
    });
    document.body.appendChild(km);
  }
  $$("[data-kebab]", el).forEach((b) => b.addEventListener("click", (e) => {
    e.stopPropagation();
    const id = b.dataset.kebab;
    const o = (state._teamCache || []).find((x) => x.id === id);
    const menu = $("#kebab-menu");
    if (menu.classList.contains("open") && menu.dataset.target === id) { closeKebabMenu(); return; }
    closeKebabMenu();
    if (!o) return;
    const r = b.getBoundingClientRect();
    menu.innerHTML = `
      <button data-edit="${esc(o.id)}">${I("pencil", 14)} Edit Details</button>
      ${o.status !== "Active" ? `<button data-act="Active" data-id="${esc(o.id)}">Set Active</button>` : ""}
      ${o.status !== "On Leave" ? `<button data-act="On Leave" data-id="${esc(o.id)}">Set On Leave</button>` : ""}
      ${o.status !== "Suspended" ? `<button data-act="Suspended" data-id="${esc(o.id)}">Suspend</button>` : ""}
      ${CLOUD_APP ? "" : `<button class="danger" data-remove="${esc(o.id)}">Remove</button>`}`;
    menu.classList.add("open");
    menu.dataset.target = id;
    const mw = 170;
    const mh = menu.offsetHeight || 180;
    const openUp = r.bottom + mh + 8 > window.innerHeight;
    const left = Math.max(8, Math.min(window.innerWidth - mw - 8, r.right - mw));
    const top = openUp ? Math.max(8, r.top - mh - 4) : r.bottom + 4;
    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;
  }));
  if (!window._kebabCloser) {
    window._kebabCloser = true;
    document.addEventListener("click", () => closeKebabMenu());
    addEventListener("scroll", () => closeKebabMenu(), true);
  }
}
function closeKebabMenu() {
  const menu = $("#kebab-menu");
  if (!menu) return;
  menu.classList.remove("open");
  menu.dataset.target = "";
  menu.innerHTML = "";
}

const CLOUD_APP = document.body.hasAttribute("data-cloud");

function ensureTeamDrawer() {
  if (document.getElementById("team-drawer")) return;
  const wrap = document.createElement("div");
  wrap.innerHTML = `
    <div class="team-drawer-backdrop" id="team-backdrop"></div>
    <aside class="team-drawer" id="team-drawer" role="dialog" aria-modal="true" aria-labelledby="drawer-title" inert>
      <div class="drawer-head"><div><h2 id="drawer-title">Add New Officer</h2><p class="sub">Register an officer and assign them to a city</p></div>
        <button class="kebab" id="team-drawer-x" aria-label="Close">${I("x", 14)}</button></div>
      <div class="drawer-sec">Personal Information</div>
      <label class="drawer-field"><span>Full Name *</span><input id="to-name" placeholder="Enter full name" autocomplete="off"></label>
      <label class="drawer-field"><span>Email Address *</span><input id="to-email" placeholder="officer@company.com" autocomplete="off"></label>
      <div class="drawer-field"><span>Phone Number *</span>
        <div class="phone-row"><select id="to-code" aria-label="Country code"><option value="+91">+91</option><option value="+1">+1</option><option value="+44">+44</option><option value="+61">+61</option></select><input id="to-phone" placeholder="98765 43210" autocomplete="off"></div></div>
      <label class="drawer-field"><span>Employee ID *</span><input id="to-id" placeholder="e.g. OFF1234" autocomplete="off"></label>
      ${CLOUD_APP ? `<label class="drawer-field"><span id="to-password-label">Password *</span>
        <input id="to-password" type="password" autocomplete="new-password" minlength="8" maxlength="256" placeholder="8 to 256 characters"></label>` : ""}
      <div class="drawer-field"><span>Job title (officer access only)</span><div class="cdrop" id="to-role"></div></div>
      <div class="drawer-sec">City &amp; Assignment</div>
      <div class="drawer-field"><span>City *</span><div class="cdrop" id="to-city-dd"></div>
        <input id="to-city" placeholder="Type new city name" autocomplete="off" style="display:none;margin-top:6px;"></div>
      <div class="drawer-field"><span>Status *</span><div class="cdrop" id="to-status"></div></div>
      <div class="drawer-field"><span>Reporting To (Optional)</span><div class="cdrop" id="to-rep"></div></div>
      <div class="muted small" id="team-form-msg" role="status" style="min-height:18px;"></div>
      <div class="drawer-actions"><button class="btn btn-outline btn-sm" id="team-cancel">Cancel</button><button class="btn btn-gradient btn-sm" id="team-submit">Add Officer</button></div>
      <p class="muted small">The officer signs in on the inspect app with <b>Employee ID + ${CLOUD_APP ? "password" : "Full Name"}</b> immediately after creation.</p>
    </aside>`;
  while (wrap.firstChild) document.body.appendChild(wrap.firstChild);
  const close = (ev) => { ev && ev.stopPropagation(); closeDrawerOnly(null); };
  document.getElementById("team-drawer-x")?.addEventListener("click", close);
  document.getElementById("team-backdrop")?.addEventListener("click", close);
  document.getElementById("team-cancel")?.addEventListener("click", close);
  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape") {
      const dr = document.getElementById("team-drawer");
      if (dr && dr.classList.contains("open")) closeDrawerOnly(null);
    }
  });
  document.getElementById("team-submit")?.addEventListener("click", submitTeamDrawer);
}

function openDrawer(el, editId) {
  const tm = state.team;
  tm.editing = editId || null;
  tm.drawer = true;
  ensureTeamDrawer();
  if (CLOUD_APP) {
    $("#to-password").value = "";
    $("#to-password-label").textContent = tm.editing ? "Reset password (leave blank to keep current)" : "Password *";
  }
  const bd = $("#team-backdrop");
  const dr = $("#team-drawer");
  dr.dataset.wired = "";
  dr.dataset.editId = tm.editing || "";
  if (bd) bd.classList.add("open");
  dr.inert = false;
  $("#sup-app").inert = true;
  dr.classList.add("open");
  document.body.style.overflow = "hidden";
  wireDrawer(el);
  $("#to-name").focus();
}
function closeDrawerOnly(el) {
  const tm = state.team;
  tm.drawer = false; tm.editing = null;
  if ($("#to-password")) $("#to-password").value = "";
  const bd = $("#team-backdrop");
  const dr = $("#team-drawer");
  if (bd) bd.classList.remove("open");
  if (dr) { dr.classList.remove("open"); dr.dataset.wired = ""; dr.inert = true; }
  $("#sup-app").inert = false;
  $("#team-add")?.focus({ preventScroll: true });
  document.body.style.overflow = "";
}
function wireDrawer(el) {
  const tm = state.team;
  const all = state._teamCache || [];
  const drawer = $("#team-drawer");
  if (!drawer || !drawer.classList.contains("open")) return;
  if (drawer.dataset.wired) return;
  drawer.dataset.wired = "1";

  const editing = tm.editing ? all.find((o) => o.id === tm.editing) : null;

  const setDrawerMode = () => {
    const h2 = drawer.querySelector(".drawer-head h2");
    const sub = drawer.querySelector(".drawer-head .sub");
    const submit = $("#team-submit");
    const idInp = $("#to-id");
    h2.textContent = editing ? "Edit Officer" : "Add New Officer";
    sub.textContent = editing ? "Update this officer's details — changes apply immediately" : "Register an officer and assign them to a city";
    if (submit) submit.textContent = editing ? "Save Changes" : "Add Officer";
    if (idInp) idInp.disabled = !!editing;
  };
  setDrawerMode();

  const cities = [...new Set(all.map((o) => o.city))].filter((c) => c && c !== "Unknown").sort();

  // City picker — select from existing cities, or choose "＋ New city…" to type.
  const cityChoices = [...cities.map((c) => ({ value: c, label: c })), { value: "__new__", label: "＋ New city…" }];
  const setCityInput = (show) => {
    const inp = $("#to-city");
    if (inp) inp.style.display = show ? "" : "none";
    if (show) inp.focus();
  };
  const cityHost = $("#to-city-dd");
  mountSingleDrop(cityHost, {
    value: editing && cities.includes(editing.city) ? editing.city : (editing ? "__new__" : (cities[0] || "__new__")),
    options: cityChoices.length ? cityChoices : [{ value: "__new__", label: "＋ New city…" }],
    onPick: (v) => {
      if (v === "__new__") setCityInput(true);
      else { setCityInput(false); const inp = $("#to-city"); if (inp) inp.value = ""; }
    },
  });
  if (cityHost && cityHost.dataset.value === "__new__") {
    setCityInput(true);
    const inp = $("#to-city");
    if (inp && editing && editing.city && editing.city !== "Unknown") inp.value = editing.city;
  }

  mountSingleDrop($("#to-role"), {
    value: editing ? editing.team_role : "Inspector",
    options: [{ value: "Inspector", label: "Inspector" }, { value: "Supervisor", label: "Supervisor" }],
    onPick: () => {},
  });
  mountSingleDrop($("#to-status"), {
    value: editing ? editing.status : "Active",
    options: [{ value: "Active", label: "Active" }, { value: "On Leave", label: "On Leave" }, { value: "Suspended", label: "Suspended" }, { value: "Pending", label: "Pending" }],
    onPick: () => {},
  });
  const repHost = $("#to-rep");
  mountSingleDrop(repHost, {
    value: editing ? (editing.reporting_to || "") : "",
    options: [{ value: "", label: "None" }, ...all.filter((o) => o.id !== tm.editing).map((o) => ({ value: o.id, label: `${o.name} (${o.id})` }))],
    onPick: () => {},
  });

  // Prefill personal fields when editing.
  if (editing) {
    $("#to-name").value = editing.name;
    $("#to-email").value = editing.email || "";
    $("#to-id").value = editing.id;
    const m = String(editing.phone || "").match(/^(\+\d{1,3})\s*(.*)$/);
    if (m) { $("#to-code").value = m[1]; $("#to-phone").value = m[2]; }
    else { $("#to-phone").value = String(editing.phone || "").replace(/^\+?91\s*/, ""); }
  } else {
    $("#to-name").value = ""; $("#to-email").value = ""; $("#to-id").value = "";
    $("#to-phone").value = ""; $("#to-code").value = "+91";
    $("#team-form-msg").textContent = "";
    const inp = $("#to-city"); if (inp) inp.value = "";
  }
}

async function submitTeamDrawer() {
  const tm = state.team;
  const msg = $("#team-form-msg");
  const say = (s) => { if (msg) msg.textContent = s; };
  const name = $("#to-name").value.trim();
  const email = $("#to-email").value.trim();
  const code = $("#to-code").value;
  const phoneInput = $("#to-phone").value.trim();
  const phoneRaw = phoneInput.replace(/[\s-]/g, "");
  const oid = $("#to-id").value.trim().toUpperCase();
  const role = $("#to-role").dataset.value || "Inspector";
  const status = $("#to-status").dataset.value || "Active";
  const rep = $("#to-rep").dataset.value || "";
  const cityChoice = $("#to-city-dd").dataset.value;
  const city = cityChoice === "__new__" ? $("#to-city").value.trim() : cityChoice;
  if (!name) return say("Full name is required.");
  if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return say("Enter a valid email address.");
  if (!phoneRaw || phoneRaw.replace(/\D/g, "").length < 7) return say("Enter a valid phone number.");
  if (!oid) return say("Employee ID is required (e.g. OFF1234).");
  if (!city) return say("Select or enter a city.");
  say("Saving…");
  const payload = {
    name, email, phone: `${code} ${phoneInput}`,
    team_role: role, role, city, reporting_to: rep, status,
  };
  const password = $("#to-password")?.value || "";
  if (CLOUD_APP && (password || !tm.editing)) {
    if (password.trim().length < 8 || password.length > 256) {
      $("#to-password").focus();
      return say("Choose an officer password with 8 to 256 characters.");
    }
    payload.password = password;
  }
  try {
    let res;
    if (tm.editing) {
      res = await fetch(`/api/dashboard/officers/${encodeURIComponent(tm.editing)}`, {
        method: "PATCH", headers: { "Content-Type": "application/json", ...authHeader() },
        body: JSON.stringify(payload),
      });
    } else {
      res = await fetch("/api/dashboard/officers", {
        method: "POST", headers: { "Content-Type": "application/json", ...authHeader() },
        body: JSON.stringify({ id: oid, ...payload }),
      });
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.error) throw new Error(data.detail || data.error || "Could not save officer.");
    tm.page = 1;
    invalidate("/api/dashboard/officers");
    const fresh = await api("/api/dashboard/officers");
    state._teamCache = (fresh.officers || []).map(normalizeOfficer);
    closeDrawerOnly(null);
    paintTeam($("#view"));
    toast(t("Saved."), "success");
  } catch (e) { say(e.message); }
}

async function vAccounts(el, seq) {
  const { accounts } = await api("/api/admin/accounts");
  if (state.navSeq !== seq) return;
  const tr = (en, hi) => LANG === "hi" ? hi : en;
  const label = role => role === "officer" ? tr("Officer", "अधिकारी") : tr("Supervisor", "पर्यवेक्षक");
  el.innerHTML = `
    <section class="access-card">
      <div class="access-tools">
        <input type="search" id="account-search" aria-label="${tr("Find an account", "खाता खोजें")}"
               placeholder="${tr("Search name or ID", "नाम या आईडी खोजें")}">
        <a href="/inspect">${tr("Open inspection desk", "निरीक्षण डेस्क खोलें")} ↗</a>
        <button class="btn btn-gradient" id="add-account">${I("plus", 18)}${tr("New account", "नया खाता")}</button>
      </div>
      <div class="access-filters">
        <select id="account-type" aria-label="${tr("Account role", "खाते की भूमिका")}">
          <option value="">${tr("All roles", "सभी भूमिकाएँ")}</option>
          <option value="officer">${label("officer")}</option>
          <option value="supervisor">${label("supervisor")}</option>
        </select>
        <select id="account-status" aria-label="${tr("Account status", "खाते की स्थिति")}">
          <option value="">${tr("All statuses", "सभी स्थितियाँ")}</option>
          ${[...new Set(accounts.map(a => a.status))].sort().map(s => `<option value="${esc(s)}">${esc(t(s))}</option>`).join("")}
        </select>
        <select id="account-sort" aria-label="${tr("Sort accounts", "खातों का क्रम")}">
          <option value="">${tr("Sort by", "क्रम चुनें")}</option>
          <option value="name">${tr("Name A–Z", "नाम अ–ज्ञ")}</option>
          <option value="id">${tr("ID A–Z", "आईडी A–Z")}</option>
        </select>
        <button id="clear-accounts" type="button" hidden>${tr("Clear filters", "फ़िल्टर हटाएँ")}</button>
        <output id="account-count"></output>
      </div>
      <div id="account-list"></div>
    </section>
    <dialog class="access-dialog" aria-labelledby="access-title">
      <form id="access-form" autocomplete="off">
        <h2 id="access-title"></h2>
        <p id="access-note"></p>
        <fieldset>
          <label>${tr("Sign-in role", "साइन इन की भूमिका")}
            <select id="access-role">
              <option value="officer">${label("officer")}</option>
              <option value="supervisor">${label("supervisor")}</option>
            </select>
          </label>
          <label>${tr("Full name", "पूरा नाम")}<input id="access-name" required maxlength="100"></label>
          <label>${tr("Login ID", "लॉगिन आईडी")}
            <input id="access-id" required pattern="[A-Za-z0-9_\\-]{2,48}" minlength="2" maxlength="48"
                   autocapitalize="characters" spellcheck="false" aria-describedby="id-format">
            <small id="id-format">${tr("2–48 letters, numbers, hyphens or underscores. Saved in uppercase.", "2–48 अंग्रेज़ी अक्षर, अंक, हाइफ़न या अंडरस्कोर। आईडी बड़े अक्षरों में सहेजी जाएगी।")}</small>
          </label>
        </fieldset>
        <label id="access-secret">${tr("New password", "नया पासवर्ड")}
          <input id="access-password" type="password" autocomplete="new-password" minlength="8" maxlength="256" required>
          <small>${tr("Use at least 8 characters. Share it privately with the account holder.", "कम से कम 8 अक्षर लिखें। पासवर्ड केवल खाताधारक को दें।")}</small>
        </label>
        <div class="access-error" role="alert"></div>
        <footer><button type="button" class="btn btn-outline">${tr("Cancel", "रद्द करें")}</button>
          <button class="btn btn-gradient" type="submit"></button></footer>
      </form>
    </dialog>`;

  const dialog = $(".access-dialog", el);
  const form = $("#access-form", el);
  const submit = $('button[type="submit"]', form);
  const message = $(".access-error", form);
  const pass = $("#access-password", form);
  const cancel = $('button[type="button"]', form);
  const reset = tr("Reset password", "पासवर्ड बदलें");
  let target, mode;
  function edit(action, account) {
    mode = action;
    target = account;
    const adding = action === "create";
    const statusChange = action === "status";
    const suspend = account?.status === "Active";
    const group = $("fieldset", form);
    group.disabled = group.hidden = !adding;
    pass.disabled = $("#access-secret", form).hidden = statusChange;
    message.textContent = "";
    const title = adding ? tr("Create account", "खाता बनाएँ") : !statusChange ? reset :
      suspend ? tr("Suspend access", "पहुँच रोकें") : tr("Activate account", "खाता सक्रिय करें");
    $("#access-title", form).textContent = title;
    const note = adding ? tr("Assign an ID to one person.", "एक व्यक्ति को एक आईडी दें।") :
      statusChange && !suspend ? tr("Sign-in will be enabled.", "साइन इन चालू हो जाएगा।") :
      tr("Active sessions will end. Inspection records will stay intact.", "सक्रिय सत्र समाप्त होंगे। निरीक्षण रिकॉर्ड सुरक्षित रहेंगे।");
    $("#access-note", form).textContent = (adding ? "" : account.name + " · " + account.id + " — ") + note;
    submit.textContent = title;
    dialog.showModal();
    (adding ? $("#access-role", form) : statusChange ? cancel : pass).focus();
  }
  cancel.onclick = () => dialog.close();
  dialog.onclose = () => form.reset();
  dialog.oncancel = event => { if (submit.disabled) event.preventDefault(); };
  $("#add-account", el).onclick = () => edit("create");

  function paint() {
    const q = $("#account-search", el).value.toLowerCase().trim();
    const list = $("#account-list", el);
    const role = $("#account-type", el).value;
    const status = $("#account-status", el).value;
    const visible = accounts.filter(a => (!role || role === a.role) && (!status || status === a.status)
      && (a.name + " " + a.id).toLowerCase().includes(q));
    const sort = $("#account-sort", el).value;
    if (sort) {
      const collator = new Intl.Collator(LANG, { numeric: true, sensitivity: "base" });
      visible.sort((a, b) => collator.compare(a[sort], b[sort]));
    }
    $("#clear-accounts", el).hidden = !q && !role && !status && !sort;
    $("#account-count", el).textContent = tr(`${visible.length} of ${accounts.length} accounts`,
      `${accounts.length} में से ${visible.length} खाते`);
    list.innerHTML = visible.map((a, index) => `
      <div class="access-row" data-row="${index}">
        <div class="access-user"><span aria-hidden="true">${esc(teamInitials(a.name))}</span>
          <div><strong>${esc(a.name)}</strong><small>${esc(a.id)}</small></div>
        </div>
        <div class="access-role">${label(a.role)}</div>
        <span class="access-state ${a.status === "Active" ? "enabled" : ""}">${esc(t(a.status))}</span>
        <div class="access-actions">
          <button data-action="reset" aria-label="${reset} · ${esc(a.id)}">${reset}</button>
          <button data-action="status" aria-label="${esc(a.id)} · ${a.status === "Active" ? t("Suspend") : t("Activate")}">${a.status === "Active" ? t("Suspend") : t("Activate")}</button>
        </div>
      </div>`).join("") || `<p class="empty">${tr("No matching accounts", "कोई खाता नहीं मिला")}</p>`;
    list.onclick = event => {
      const button = event.target.closest("[data-action]");
      if (button) edit(button.dataset.action, visible[Number(button.closest("[data-row]").dataset.row)]);
    };
  }
  $("#account-search", el).oninput = paint;
  $$(".access-filters select", el).forEach(select => { select.onchange = paint; });
  $("#clear-accounts", el).onclick = () => {
    $("#account-search", el).value = "";
    $$(".access-filters select", el).forEach(select => { select.value = ""; });
    paint();
    $("#account-search", el).focus();
  };
  paint();

  form.onsubmit = async event => {
    event.preventDefault();
    if (submit.disabled) return;
    const creating = mode === "create";
    const role = creating ? $("#access-role", form).value : target.role;
    const id = creating ? $("#access-id", form).value.trim().toUpperCase() : target.id;
    const base = role === "officer" ? "/api/dashboard/officers" : "/api/admin/supervisors";
    const body = mode === "status" ? { status: target.status === "Active" ? "Suspended" : "Active" } : { password: pass.value };
    if (creating) Object.assign(body, { id, name: $("#access-name", form).value.trim() });
    submit.disabled = cancel.disabled = true;
    const actionLabel = submit.textContent;
    submit.textContent = tr("Saving…", "सहेज रहे हैं…");
    form.setAttribute("aria-busy", "true");
    message.textContent = "";
    try {
      const res = await fetch(creating ? base : base + "/" + encodeURIComponent(id), {
        method: creating ? "POST" : "PATCH",
        headers: { ...authHeader(), "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (res.status === 401) return InspectionSession.signIn();
      const data = await res.json();
      if (!res.ok || data.status !== "ok") {
        message.textContent = data.error || data.detail || t("Could not save changes.");
        return;
      }
      pass.value = "";
      dialog.close();
      invalidate("/api/dashboard/officers");
      toast(t("Saved."), "success");
      if (seq === state.navSeq) navigate("accounts", null, { force: true });
    } catch {
      message.textContent = tr("Couldn’t confirm the change. Refresh accounts before retrying.", "बदलाव की पुष्टि नहीं हो सकी। पहले खाते फिर से लोड करें।");
    } finally {
      submit.disabled = cancel.disabled = false;
      form.setAttribute("aria-busy", "false");
      submit.textContent = actionLabel;
    }
  };
}


async function vSettings(el) {
  const seq = state.navSeq;
  const health = (await apiCached("/api/health")).data;
  if (seq !== state.navSeq) return;
  el.innerHTML = `
    <div class="card">
      <h2>Service status</h2>
      <div class="det-kv"><span class="k">Rule set</span><span class="v">${esc(health.rule_set.rule_set_id)} — ${esc(health.rule_set.title)}</span></div>
      <div class="det-kv"><span class="k">OCR service</span><span class="v">${health.ocr_service && health.ocr_service.reachable ? "reachable (" + esc(health.ocr_service.service || "OCR") + ")" : "unreachable"}</span></div>
    </div>
    <div class="card">
      <h2>Change Password</h2>
      <p class="sub">Changing your password signs you out on all devices.</p>
      <div class="inline-form">
        <input id="pw-current" aria-label="Current password" type="password" placeholder="Current password" autocomplete="current-password">
        <input id="pw-new" aria-label="New password" type="password" minlength="8" maxlength="256" placeholder="New password (min 8 characters)" autocomplete="new-password">
        <button class="btn btn-gradient btn-sm" id="pw-change">Update</button>
      </div>
      <div class="muted" id="pw-msg" role="status" style="margin-top:10px;"></div>
    </div>
    <div class="card">
      <h2>${t("Language")}</h2>
      <p class="sub">${t("Interface language only — official documents and stored records keep English")}</p>
      <div class="lang-row">
        <button class="lang-opt${LANG === "en" ? " on" : ""}" data-lang="en" type="button">English</button>
        <button class="lang-opt${LANG === "hi" ? " on" : ""}" data-lang="hi" type="button">हिन्दी</button>
      </div>
    </div>
`;
  $$("[data-lang]", el).forEach((b) => b.addEventListener("click", () => {
    setLang(b.dataset.lang);
    toast(t("Language"), "success");
  }));
  $("#pw-change").addEventListener("click", async () => {
    const msg = $("#pw-msg");
    const current = $("#pw-current").value;
    const next = $("#pw-new").value;
    if (next.trim().length < 8) { msg.textContent = "New password must be at least 8 characters."; return; }
    const res = await fetch("/api/auth/change-password", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeader() },
      body: JSON.stringify({ current, new: next }),
    });
    if (res.ok) {
      InspectionSession.signIn();
    } else {
      const data = await res.json().catch(() => ({}));
      msg.textContent = data.detail || "Could not update password.";
    }
  });
}

/* ================= boot ================= */
async function boot() {
  const me = await InspectionSession.open("supervisor");
  if (!me) return;
  $("#sup-gate").remove();
  state.isAdmin = me.role === "admin";
  $("#account-nav").hidden = !state.isAdmin;
  state.sup = { id: me.id, name: me.name };
  const lang = (me.prefs || {}).lang;
  if ((lang === "en" || lang === "hi") && lang !== LANG) { LANG = lang; try { localStorage.setItem(PREFS_KEY, JSON.stringify(LANG)); } catch (e) {} }
  document.documentElement.lang = LANG;
  applyNavLang();
  dashboardEvents();
  const menu = $("#menu-toggle");
  function toggleMenu(open) {
    $(".sidebar").classList.toggle("expanded", open);
    menu.setAttribute("aria-expanded", String(open));
  }
  menu.addEventListener("click", () => toggleMenu(menu.getAttribute("aria-expanded") !== "true"));
  $(".sidebar").addEventListener("keydown", event => {
    if (event.key === "Escape") { toggleMenu(false); menu.focus(); }
  });
  $("#sup-app").classList.remove("hidden");
  $("#sup-who").textContent = me.name;
  $("#sup-code").textContent = state.isAdmin ? "Full access" : me.id;
  const ava = $("#sup-avatar");
  if (ava) ava.textContent = teamInitials(me.name || "Supervisor");
  $$("#side-nav button").forEach((b) => b.addEventListener("click", () => {
    state.selectedRun = null;
    if (state.team && state.team.drawer) closeDrawerOnly(null);
    toggleMenu(false);
    navigate(b.dataset.view);
    $("#page-title").focus({ preventScroll: true });
  }));
  $("#sup-logout").addEventListener("click", async () => {
    try { await api("/api/auth/logout", { method: "POST" }); } catch (e) { /* ignore */ }
    InspectionSession.signIn();
  });
  // No auto re-render: a lightweight 45s poll checks totals and shows a
  // "New scans — Refresh" pill instead of rebuilding the page behind the user.
  // Skipped when the tab is hidden, when typing in search, or on details/map.
  setInterval(async () => {
    try {
      if (document.hidden) return;
      if (["details", "map", "settings", "team"].includes(state.view)) return;
      const searchFocused = document.activeElement && document.activeElement.id === "rep-search";
      if (searchFocused) return;
      const ov = await api("/api/dashboard/overview");
      if (state.lastScanTotal >= 0 && (ov.total_scans || 0) > state.lastScanTotal) {
        renderRefreshPill(true);
      }
      state.lastScanTotal = ov.total_scans || 0;
    } catch (e) { /* poll is best-effort; manual Refresh always works */ }
  }, 45000);
  navigate("dashboard");
  try {
    const ov0 = await api("/api/dashboard/overview");
    state.lastScanTotal = ov0.total_scans || 0;
  } catch (e) { /* ignore */ }
}

document.addEventListener("DOMContentLoaded", boot);
})();
