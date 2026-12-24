export type Lang = "en" | "si";

export interface GuideSection {
  id: string;
  title: Record<Lang, string>;
  intro: Record<Lang, string>;
  steps: Record<Lang, string[]>;
}

export const GUIDE_TITLE: Record<Lang, string> = {
  en: "Samsons Distributing OS — User Guide",
  si: "Samsons Distributing OS — පරිශීලක මාර්ගෝපදේශය",
};

export const GUIDE_SUBTITLE: Record<Lang, string> = {
  en: "How to use each part of the system, step by step.",
  si: "පද්ධතියේ එක් එක් කොටස පියවරෙන් පියවර භාවිතා කරන ආකාරය.",
};

export const GUIDE_SECTIONS: GuideSection[] = [
  {
    id: "login",
    title: { en: "1. Signing in", si: "1. පිවිසීම (Login)" },
    intro: {
      en: "Every person uses their own account. What you see depends on your role.",
      si: "සෑම කෙනෙකුටම තමන්ගේම ගිණුමක් ඇත. ඔබට පෙනෙන දේ ඔබේ භූමිකාව (role) මත රඳා පවතී.",
    },
    steps: {
      en: [
        "Open the system and enter your email and password, then press Sign In.",
        "If you were given a temporary password, you must set a new one before using the system.",
        "To leave, open your name at the top right and choose Sign out.",
        "If a page says you have no access, ask the admin to give your role that permission.",
      ],
      si: [
        "පද්ධතිය විවෘත කර ඔබේ ඊමේල් සහ මුරපදය ඇතුළත් කර Sign In ඔබන්න.",
        "තාවකාලික මුරපදයක් ලැබී ඇත්නම්, පද්ධතිය භාවිතා කිරීමට පෙර නව මුරපදයක් සකසන්න.",
        "පිටවීමට දකුණු පස ඉහළ ඇති ඔබේ නම ඔබා Sign out තෝරන්න.",
        "පිටුවක් භාවිතයට අවසර නැතැයි පෙන්වුවහොත්, එම අවසරය ඔබේ භූමිකාවට ලබාදෙන ලෙස admin ගෙන් ඉල්ලන්න.",
      ],
    },
  },
  {
    id: "dashboard",
    title: { en: "2. Dashboard", si: "2. උපකරණ පුවරුව (Dashboard)" },
    intro: {
      en: "A quick picture of the business when you sign in.",
      si: "ඔබ පිවිසි විට ව්‍යාපාරයේ තත්ත්වය ඉක්මනින් පෙන්වන පුවරුවයි.",
    },
    steps: {
      en: [
        "The cards at the top show sales, receivables and stock figures.",
        "Charts show how sales are moving over time.",
        "The bell icon at the top shows alerts (for example low stock). Press View on an alert to go straight to the page that needs attention.",
        "While data is loading you will see grey placeholder boxes. They fill in when the data arrives.",
      ],
      si: [
        "ඉහළ ඇති කාඩ්පත්වල විකුණුම්, ලැබිය යුතු මුදල් සහ තොග සංඛ්‍යා පෙන්වයි.",
        "ප්‍රස්තාර මගින් කාලයත් සමඟ විකුණුම් වෙනස් වන ආකාරය පෙන්වයි.",
        "ඉහළ ඇති සීනුව ලකුණෙන් ඇඟවීම් (උදා: අඩු තොග) පෙන්වයි. අවධානය අවශ්‍ය පිටුවට යාමට ඇඟවීමේ View බොත්තම ඔබන්න.",
        "දත්ත පූරණය වන විට අළු පැහැති තාවකාලික කොටු පෙනේ. දත්ත ලැබුණු පසු ඒවා පිරේ.",
      ],
    },
  },
  {
    id: "products",
    title: { en: "3. Products", si: "3. නිෂ්පාදන (Products)" },
    intro: {
      en: "The list of items you sell. Stock is kept in bottles; the case size says how many bottles are in one case.",
      si: "ඔබ විකුණන භාණ්ඩ ලැයිස්තුවයි. තොග බෝතල් වලින් තබා ගන්නා අතර, case ප්‍රමාණයෙන් එක් case එකක බෝතල් ගණන දැක්වේ.",
    },
    steps: {
      en: [
        "Open Products and press Add Product.",
        "Fill in the name, brand, category and variant (for example 500ml).",
        "Enter Units per Case, the low-stock alert level, the purchase cost per bottle and the selling price per bottle. The case price is worked out for you.",
        "Opening Stock (cases) is optional. Fill it only if stock is already in the warehouse; it also needs an expiry date, or one is set automatically.",
        "To stop selling an item, archive it (set it Inactive). A product that already has stock or sales history cannot be deleted, only archived. This protects your old records.",
      ],
      si: [
        "Products විවෘත කර Add Product ඔබන්න.",
        "නම, සන්නාමය (brand), ප්‍රවර්ගය සහ variant (උදා: 500ml) පුරවන්න.",
        "Units per Case, අඩු තොග ඇඟවීමේ මට්ටම, බෝතලයක මිලදී ගැනීමේ පිරිවැය සහ බෝතලයක විකුණුම් මිල ඇතුළත් කරන්න. case මිල ස්වයංක්‍රීයව ගණනය වේ.",
        "Opening Stock (cases) අවශ්‍ය නම් පමණක් පුරවන්න. ගබඩාවේ දැනටමත් තොග ඇත්නම් පමණි; ඒ සඳහා කල් ඉකුත්වන දිනයක් ද ඇතුළත් කරන්න, නැතහොත් ස්වයංක්‍රීයව දිනයක් යොදයි.",
        "භාණ්ඩයක් විකිණීම නැවැත්වීමට එය archive (Inactive) කරන්න. තොග හෝ විකුණුම් ඉතිහාසයක් ඇති භාණ්ඩයක් මකා දැමිය නොහැක, archive පමණක් කළ හැක. මෙය ඔබේ පැරණි වාර්තා ආරක්ෂා කරයි.",
      ],
    },
  },
  {
    id: "inventory",
    title: { en: "4. Inventory & stock", si: "4. තොග (Inventory)" },
    intro: {
      en: "Shows what is in the warehouse by batch and expiry date. Oldest expiry is sold first (FEFO).",
      si: "ගබඩාවේ ඇති තොග batch සහ කල් ඉකුත්වන දිනය අනුව පෙන්වයි. කල් ඉකුත්වන දිනය ළඟම ඇති තොග මුලින් විකිණේ (FEFO).",
    },
    steps: {
      en: [
        "Open Inventory to see on-hand, reserved and damaged bottles for each product.",
        "To bring new stock in, use Stock Adjustment and choose Receive stock. Enter the cases, batch number and expiry date.",
        "Use the same screen to write off damaged or expired bottles, or to correct a count. Always enter a note.",
        "Click a product row to see its batches and movement history.",
      ],
      si: [
        "සෑම නිෂ්පාදනයක් සඳහාම ඇති, වෙන් කළ (reserved) සහ හානි වූ බෝතල් බැලීමට Inventory විවෘත කරන්න.",
        "නව තොග ඇතුළත් කිරීමට Stock Adjustment භාවිතා කර Receive stock තෝරන්න. cases ගණන, batch අංකය සහ කල් ඉකුත්වන දිනය ඇතුළත් කරන්න.",
        "හානි වූ හෝ කල් ඉකුත් වූ බෝතල් ඉවත් කිරීමට හෝ ගණන් නිවැරදි කිරීමට ද මෙම තිරයම භාවිතා කරන්න. සැමවිටම සටහනක් ඇතුළත් කරන්න.",
        "නිෂ්පාදනයක පේළිය ඔබා එහි batch සහ චලන ඉතිහාසය බලන්න.",
      ],
    },
  },
  {
    id: "customers",
    title: { en: "5. Customers (shops)", si: "5. පාරිභෝගිකයින් (කඩ)" },
    intro: {
      en: "Each shop has a profile with its discount and balance.",
      si: "සෑම කඩයකටම එහි වට්ටම සහ ශේෂය සහිත පැතිකඩක් ඇත.",
    },
    steps: {
      en: [
        "Open Customers and press Add Customer. Enter name, contact person, phone and address.",
        "Set the customer discount and credit terms if the shop has them.",
        "Click a customer to see their orders, invoices and what they owe.",
      ],
      si: [
        "Customers විවෘත කර Add Customer ඔබන්න. නම, සම්බන්ධ පුද්ගලයා, දුරකථන අංකය සහ ලිපිනය ඇතුළත් කරන්න.",
        "කඩයට වට්ටමක් හෝ ණය කොන්දේසි ඇත්නම් ඒවා සකසන්න.",
        "පාරිභෝගිකයෙකු ඔබා ඔහුගේ ඇණවුම්, ඉන්වොයිස් සහ ගෙවිය යුතු මුදල බලන්න.",
      ],
    },
  },
  {
    id: "orders",
    title: { en: "6. Sales & Orders", si: "6. විකුණුම් සහ ඇණවුම් (Orders)" },
    intro: {
      en: "Used when a rep takes an order from a shop. Prices and totals are always calculated by the system.",
      si: "නියෝජිතයෙකු කඩයකින් ඇණවුමක් ගන්නා විට මෙය භාවිතා වේ. මිල සහ එකතු කිරීම් සැමවිටම පද්ධතිය විසින් ගණනය කෙරේ.",
    },
    steps: {
      en: [
        "Press New Order, choose the customer and add products and quantities.",
        "The order moves: Draft → Confirmed → Completed. Confirming reserves the stock. Completing takes the stock out and creates the invoice.",
        "A discount above 15% (or above the customer's own discount) needs approval from someone allowed to approve high discounts. The maximum is 50%.",
        "Click an order row to open it. The main button at the top moves it to the next step. Use the More menu for Hold, Cancel and similar actions.",
        "Cash orders are paid at the Counter POS. Use the link on the order. A fully paid order completes by itself.",
      ],
      si: [
        "New Order ඔබා පාරිභෝගිකයා තෝරා භාණ්ඩ සහ ප්‍රමාණ එකතු කරන්න.",
        "ඇණවුම Draft → Confirmed → Completed ලෙස ගමන් කරයි. Confirm කිරීමෙන් තොග වෙන් වේ. Complete කිරීමෙන් තොග ඉවත් වී ඉන්වොයිසය සෑදේ.",
        "15% ට වැඩි (හෝ පාරිභෝගිකයාගේම වට්ටමට වඩා වැඩි) වට්ටමකට, ඉහළ වට්ටම් අනුමත කිරීමට අවසර ඇති අයෙකුගේ අනුමැතිය අවශ්‍යයි. උපරිමය 50% කි.",
        "ඇණවුමක පේළිය ඔබා එය විවෘත කරන්න. ඉහළ ඇති ප්‍රධාන බොත්තමෙන් ඊළඟ පියවරට යයි. Hold, Cancel වැනි ක්‍රියා සඳහා More මෙනුව භාවිතා කරන්න.",
        "මුදල් ඇණවුම් Counter POS හි ගෙවනු ලැබේ. ඇණවුමේ ඇති සබැඳිය භාවිතා කරන්න. සම්පූර්ණයෙන් ගෙවූ ඇණවුම ස්වයංක්‍රීයව සම්පූර්ණ වේ.",
      ],
    },
  },
  {
    id: "pos",
    title: { en: "7. Counter POS", si: "7. කවුන්ටර් POS" },
    intro: {
      en: "For selling over the counter at the warehouse.",
      si: "ගබඩාවේ කවුන්ටරයෙන් සෘජුව විකිණීම සඳහා.",
    },
    steps: {
      en: [
        "Open Counter POS and tap products to add them to the cart.",
        "Choose Cash, Bank Transfer or Credit, enter the amount received, and complete the sale.",
        "An invoice is created automatically and can be printed.",
      ],
      si: [
        "Counter POS විවෘත කර භාණ්ඩ ඔබා කරත්තයට එකතු කරන්න.",
        "Cash, Bank Transfer හෝ Credit තෝරා, ලැබුණු මුදල ඇතුළත් කර විකුණුම සම්පූර්ණ කරන්න.",
        "ඉන්වොයිසයක් ස්වයංක්‍රීයව සෑදෙන අතර එය මුද්‍රණය කළ හැක.",
      ],
    },
  },
  {
    id: "invoices",
    title: { en: "8. Invoices & Payments", si: "8. ඉන්වොයිස් සහ ගෙවීම්" },
    intro: {
      en: "Invoices are created by the system. Use Payments to record money received.",
      si: "ඉන්වොයිස් පද්ධතිය විසින් සාදනු ලැබේ. ලැබෙන මුදල් සටහන් කිරීමට Payments භාවිතා කරන්න.",
    },
    steps: {
      en: [
        "Open Invoices to find, view and print any invoice.",
        "Open Payments to record a payment from a shop against its unpaid invoices.",
        "Any price difference charged on a free replacement (see Van Stock) is added to the shop's balance. Collect it here.",
      ],
      si: [
        "ඕනෑම ඉන්වොයිසයක් සොයා බැලීමට සහ මුද්‍රණයට Invoices විවෘත කරන්න.",
        "කඩයකින් ලැබෙන ගෙවීමක් එහි ගෙවා නැති ඉන්වොයිස් වලට එරෙහිව සටහන් කිරීමට Payments විවෘත කරන්න.",
        "නොමිලේ ප්‍රතිස්ථාපනයක් (Van Stock බලන්න) සඳහා අය කළ මිල වෙනස කඩයේ ශේෂයට එකතු වේ. එය මෙතැනින් අය කරගන්න.",
      ],
    },
  },
  {
    id: "returns",
    title: { en: "9. Returns", si: "9. ආපසු ලබාදීම් (Returns)" },
    intro: {
      en: "For goods a customer brings back.",
      si: "පාරිභෝගිකයෙකු ආපසු ගෙන එන භාණ්ඩ සඳහා.",
    },
    steps: {
      en: [
        "Open Returns and record the product, quantity and condition (Good, Damaged or Expired).",
        "Good stock can go back into inventory. Damaged and expired stock is written off.",
        "The customer can be given a credit to their account or a cash refund.",
      ],
      si: [
        "Returns විවෘත කර නිෂ්පාදනය, ප්‍රමාණය සහ තත්ත්වය (Good, Damaged හෝ Expired) සටහන් කරන්න.",
        "හොඳ තත්ත්වයේ තොග නැවත inventory වලට යා හැක. හානි වූ සහ කල් ඉකුත් වූ තොග කපා හරිනු ලැබේ.",
        "පාරිභෝගිකයාට ගිණුමට ණය (credit) එකක් හෝ මුදල් ආපසු ගෙවීමක් ලබාදිය හැක.",
      ],
    },
  },
  {
    id: "vehicles",
    title: { en: "10. Vehicles & Drivers", si: "10. වාහන සහ රියදුරන්" },
    intro: {
      en: "Register your lorries and drivers before you create trips.",
      si: "ගමන් (trips) සෑදීමට පෙර ඔබේ ලොරි සහ රියදුරන් ලියාපදිංචි කරන්න.",
    },
    steps: {
      en: [
        "Open Vehicles & Drivers and add each lorry with its registration number and capacity in cases.",
        "Add each driver and assign them to a vehicle.",
        "A vehicle in maintenance or a driver who is off duty cannot be put on a trip.",
      ],
      si: [
        "Vehicles & Drivers විවෘත කර සෑම ලොරියක්ම එහි ලියාපදිංචි අංකය සහ cases ධාරිතාව සමඟ එකතු කරන්න.",
        "සෑම රියදුරෙකුම එකතු කර ඔවුන් වාහනයකට පවරන්න.",
        "නඩත්තුවේ ඇති වාහනයක් හෝ රාජකාරියෙන් බැහැර රියදුරෙකු ගමනකට යෙදිය නොහැක.",
      ],
    },
  },
  {
    id: "vanstock",
    title: { en: "11. Van Stock (lorry trips)", si: "11. ලොරි තොග (Van Stock)" },
    intro: {
      en: "Used when the agency loads a lorry and distributes. Stock leaves the warehouse when the lorry is loaded.",
      si: "ආයතනය ලොරියක් පටවා බෙදාහරින විට මෙය භාවිතා වේ. ලොරිය පටවන විට තොග ගබඩාවෙන් ඉවත් වේ.",
    },
    steps: {
      en: [
        "Start a trip: choose the vehicle, driver and the reps going with them, then load the stock (cases and bottles).",
        "If the same lorry has stock left from the last trip, it is already on board as the Opening balance. Load only the top-up.",
        "If the lorry comes back and goes out again the same day, press Load Trip 2 and enter only the new stock. A loaded trip cannot be edited. If the quantity was wrong, an Admin can open the trip on the lorry's card and press Cancel load before anything is sold, then load it again.",
        "Sell to shops from the lorry. Each sale creates an invoice.",
        "When shops give back old bottles, press Add return and enter only their value at the old price. If you gave good bottles in exchange, do not enter them: the End Day count bills them at today's price. If today's price is higher, the driver collects the difference in cash.",
        "At the end of the day press End Day once for all the trips. First count every product left on the lorry (cases and bottles) and any bottles damaged on the lorry. Do not count old bottles taken back from shops. Whatever is missing is treated as sold and invoiced. Then enter the returns and expenses.",
        "Leave the box ticked to keep the leftover good stock on the lorry for tomorrow. Untick it to unload everything back to the warehouse.",
        "Last, count the cash handed in. If bottles were lost, they were billed as sold, so the cash will be short. Choose the reason and who pays for it.",
      ],
      si: [
        "ගමනක් අරඹන්න: වාහනය, රියදුරා සහ ඔවුන් සමඟ යන නියෝජිතයන් තෝරා, පසුව තොග (cases සහ බෝතල්) පටවන්න.",
        "එම ලොරියේම පෙර ගමනෙන් ඉතිරි තොග තිබේ නම්, ඒවා Opening balance ලෙස දැනටමත් ලොරියේ ඇත. අමතරව අවශ්‍ය ප්‍රමාණය පමණක් පටවන්න.",
        "ලොරිය ආපසු පැමිණ එදිනම නැවත පිටත් වේ නම්, Load Trip 2 ඔබා අලුතින් පටවන තොග පමණක් ඇතුළත් කරන්න. පැටවූ ගමනක් වෙනස් කළ නොහැක. ප්‍රමාණය වැරදි නම්, කිසිවක් විකිණීමට පෙර Admin කෙනෙකුට ලොරියේ කාඩ්පතෙන් එම ගමන විවෘත කර Cancel load ඔබා, නැවත පැටවිය හැක.",
        "ලොරියෙන් කඩවලට විකුණන්න. සෑම විකුණුමකටම ඉන්වොයිසයක් සෑදේ.",
        "කඩයක් බෝතල් ආපසු දෙන විට Return එකක් ගන්න. Add return ඔබා ආපසු දුන් බෝතල්වල පැරණි මිල අනුව වටිනාකම පමණක් ඇතුළත් කරන්න. හුවමාරුවට දුන් හොඳ බෝතල් ඇතුළත් නොකරන්න: End Day ගණන් කිරීමේදී ඒවා අද මිලට ගණන් වේ. අද මිල වැඩි නම්, රියදුරා වෙනස මුදලින් ලබා ගනී.",
        "දවස අවසානයේ End Day ඔබන්න. පළමුව ලොරියේ ඉතිරි සෑම භාණ්ඩයක්ම (cases සහ බෝතල්) සහ ලොරියේදී හානි වූ බෝතල් ගණන් කරන්න. කඩවලින් ආපසු ගත් පැරණි බෝතල් ගණන් නොකරන්න. අඩු ප්‍රමාණය විකුණූ ලෙස සලකා ඉන්වොයිස් කෙරේ. පසුව returns සහ වියදම් ඇතුළත් කරන්න.",
        "ඉතිරි හොඳ තොග හෙට වෙනුවෙන් ලොරියේම තබා ගැනීමට කොටුව ටික් කර තබන්න. සියල්ල ගබඩාවට ආපසු බාන්නේ නම් ටික් ඉවත් කරන්න.",
        "අවසානයේ ලැබුණු මුදල් ගණන් කරන්න. බෝතල් නැති වී ඇත්නම් ඒවා විකුණූ ලෙස ගණන් වන බැවින් මුදල් අඩු වේ. හේතුව සහ එය ගෙවන්නේ කවුරුන්ද යන්න තෝරන්න.",
      ],
    },
  },
  {
    id: "reports",
    title: { en: "12. Reports & Analytics", si: "12. වාර්තා සහ විශ්ලේෂණ" },
    intro: {
      en: "Summaries of sales, stock and money.",
      si: "විකුණුම්, තොග සහ මුදල් පිළිබඳ සාරාංශ.",
    },
    steps: {
      en: [
        "Open Reports & Analytics and choose a report and date range.",
        "Tables can be printed or saved as PDF from your browser.",
      ],
      si: [
        "Reports & Analytics විවෘත කර වාර්තාවක් සහ දින පරාසයක් තෝරන්න.",
        "වගු ඔබේ බ්‍රවුසරයෙන් මුද්‍රණය කිරීමට හෝ PDF ලෙස සුරැකීමට හැක.",
      ],
    },
  },
  {
    id: "admin",
    title: { en: "13. Users, Roles & Settings (admin)", si: "13. පරිශීලකයින්, භූමිකා සහ සැකසුම් (admin)" },
    intro: {
      en: "Only for administrators.",
      si: "පරිපාලකයින් සඳහා පමණි.",
    },
    steps: {
      en: [
        "Users & Roles: add staff, give each a role, and decide which pages and actions each role can use.",
        "New users get a temporary password and must change it at first sign-in.",
        "Settings: system options such as FEFO stock picking.",
      ],
      si: [
        "Users & Roles: කාර්ය මණ්ඩලය එකතු කර, ඒ සෑම කෙනෙකුටම භූමිකාවක් දී, එක් එක් භූමිකාවට භාවිතා කළ හැකි පිටු සහ ක්‍රියා තීරණය කරන්න.",
        "නව පරිශීලකයින්ට තාවකාලික මුරපදයක් ලැබෙන අතර පළමු පිවිසුමේදී එය වෙනස් කළ යුතුයි.",
        "Settings: FEFO තොග තෝරා ගැනීම වැනි පද්ධති විකල්ප.",
      ],
    },
  },
  {
    id: "tips",
    title: { en: "14. Handy tips", si: "14. ප්‍රයෝජනවත් උපදෙස්" },
    intro: { en: "Small things that save time.", si: "කාලය ඉතිරි කරන කුඩා දේවල්." },
    steps: {
      en: [
        "The system also works on a phone. Menus open from the button at the top left.",
        "Prices and totals are always recalculated by the server, so a wrong figure on screen cannot be saved.",
        "If you see 'Backend API disconnected', tell your administrator. The server or database may be down.",
        "Never share your password. Sign out on shared computers.",
      ],
      si: [
        "පද්ධතිය දුරකථනයකින් ද භාවිතා කළ හැක. මෙනු ඉහළ වම්පස ඇති බොත්තමෙන් විවෘත වේ.",
        "මිල සහ එකතු කිරීම් සැමවිටම සේවාදායකය (server) විසින් නැවත ගණනය කරන බැවින්, තිරයේ වැරදි අගයක් සුරැකිය නොහැක.",
        "'Backend API disconnected' පෙනෙන්නේ නම් ඔබේ පරිපාලකයාට දන්වන්න. සේවාදායකය හෝ දත්ත ගබඩාව අක්‍රිය විය හැක.",
        "ඔබේ මුරපදය කිසිවෙකුට නොදෙන්න. හවුල් පරිගණක වලදී Sign out කරන්න.",
      ],
    },
  },
];
