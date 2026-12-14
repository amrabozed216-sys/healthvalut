/* Language layer: English and Arabic for the patient screens.
   Chosen language lives in localStorage (hv_lang). Arabic sets dir="rtl" on
   the document. Strings are translated by longest-match phrase replacement on
   the rendered page, so a screen that is not in the dictionary simply stays in
   English rather than breaking. */
(function () {
  const KEY = 'hv_lang';
  const get = () => { try { return localStorage.getItem(KEY) === 'ar' ? 'ar' : 'en'; } catch (e) { return 'en'; } };
  const set = l => { try { localStorage.setItem(KEY, l === 'ar' ? 'ar' : 'en'); } catch (e) {} };

  /* Longest first: "Add a medicine I take" must win over "medicine". */
  const AR = [
    ['Hello, ', 'أهلاً '],
    ['From ', 'من '],
    ['days', 'أيام'],
    ['Not taken yet', 'لم يتم بعد'],
    ['Due', 'مستحقة'],
    ['Add', 'أضف'],
    ['Cancel', 'إلغاء'],
    ['Save', 'حفظ'],
    ['Back', 'رجوع'],
    ['Close', 'إغلاق'],
    ['Add a medicine a doctor prescribed', 'أضف دواءً وصفه الطبيب'],
    ['Add a medicine I take', 'أضف دواءً أتناوله'],
    ['Add it yourself, then we check it against your other medicines, allergies and conditions.', 'أضفه بنفسك، ثم نفحصه مقابل أدويتك الأخرى والحساسية والأمراض.'],
    ['Start now & check safety', 'ابدأ الآن وافحص السلامة'],
    ['Prescribed by your doctor', 'وصفه طبيبك'],
    ['Simulated assistant: no model key is installed on this server, so the answers come from a scripted safety flow in the app. It still reads your record and books real appointments here.', 'مساعد تجريبي: لا يوجد مفتاح نموذج على هذا الخادم، لذا تأتي الإجابات من مسار سلامة مكتوب داخل التطبيق. ما زال يقرأ سجلك ويحجز المواعيد هنا.'],
    ['Live model: ', 'نموذج مباشر: '],
    ['Offline demo: the assistant runs inside this page from a scripted flow. No model is called.', 'عرض دون اتصال: يعمل المساعد داخل هذه الصفحة بمسار مكتوب. لا يتم استدعاء أي نموذج.'],
    ['Ask about a medicine or symptom', 'اسأل عن دواء أو عرض'],
    ['Ask me anything, or tap the mic', 'اسألني أي شيء، أو اضغط الميكروفون'],
    ['I will read my answers out loud.', 'سأقرأ إجاباتي بصوت عالٍ.'],
    ['Answers stay on screen.', 'الإجابات تبقى على الشاشة.'],
    ['Voice input needs Chrome, Edge or Safari. Type instead.', 'إدخال الصوت يحتاج Chrome أو Edge أو Safari. اكتب بدلاً من ذلك.'],
    ['Speak your question', 'تحدث بسؤالك'],
    ['Stop listening', 'إيقاف الاستماع'],
    ['Listening... speak now.', 'أستمع... تحدث الآن.'],
    ['Listening...', 'أستمع...'],
    ['Microphone could not start on this device.', 'تعذر تشغيل الميكروفون على هذا الجهاز.'],
    ['HealthVault assistant', 'مساعد HealthVault'],
    ['Clear chat', 'مسح المحادثة'],
    ['Close', 'إغلاق'],
    ['Send', 'إرسال'],
    ['Try again', 'حاول مرة أخرى'],
    ['Settings', 'الإعدادات'],
    ['Language', 'اللغة'],
    ['English', 'الإنجليزية'],
    ['Arabic', 'العربية'],
    ['Voice', 'الصوت'],
    ['Voice on', 'الصوت مفعل'],
    ['Voice off', 'الصوت متوقف'],
    ['Sign out', 'تسجيل الخروج'],
    ['Patient number', 'رقم المريض'],
    ['Next doses', 'الجرعات القادمة'],
    ['Health profile', 'الملف الصحي'],
    ['Blood type', 'فصيلة الدم'],
    ['City', 'المدينة'],
    ['Taken', 'تم'],
    ['Taken late', 'تم متأخراً'],
    ['Missed', 'فائتة'],
    ['DUE', 'مستحقة'],
    ['active', 'نشط'],
    ['Active', 'نشط'],
    ['prescribed', 'موصوف'],
    ['stopped', 'موقوف'],
    ['done', 'منته'],
    ['Add lab test', 'أضف تحليلاً'],
    ['Lab results', 'نتائج التحاليل'],
    ['No tests yet.', 'لا توجد تحاليل بعد.'],
    ['Delete', 'حذف'],
    ['My medical ID', 'هويتي الطبية'],
    ['Show this to your doctor. Any QR reader shows the summary. A HealthVault doctor account can open the full record with the ID.', 'أظهر هذا لطبيبك. أي قارئ QR يعرض الملخص. حساب طبيب HealthVault يمكنه فتح السجل الكامل بالرقم.'],
    ['Summary in the QR', 'الملخص داخل رمز QR'],
    ['Open patient record', 'افتح سجل المريض'],
    ['Patient number (from the patient or their QR)', 'رقم المريض (من المريض أو رمزه)'],
    ['Open record', 'افتح السجل'],
    ['Book', 'احجز'],
    ['Booked', 'محجوز'],
    ['Find a doctor', 'ابحث عن طبيب'],
    ['Find a nearby doctor', 'ابحث عن طبيب قريب'],
    ['Doctors', 'الأطباء'],
    ['Doctor', 'طبيب'],
    ['Medicines', 'الأدوية'],
    ['Medicine', 'دواء'],
    ['Labs', 'التحاليل'],
    ['Assistant', 'المساعد'],
    ['Home', 'الرئيسية'],
    ['My ID', 'هويتي'],
    ['Manager', 'المدير'],
    ['Sign in', 'تسجيل الدخول'],
    ['Email', 'البريد'],
    ['Password', 'كلمة المرور'],
    ['Open demo patient', 'افتح مريض التجربة'],
    ['Open the manager account', 'افتح حساب المدير'],
    ['Open SOS', 'افتح الطوارئ'],
    ['SOS', 'طوارئ'],
    ['Call 123 or go to the nearest emergency department.', 'اتصل ١٢٣ أو اذهب إلى أقرب قسم طوارئ.'],
    ['Ask the assistant', 'اسأل المساعد'],
    ['What you can do now', 'ما يمكنك فعله الآن'],
    ['Skipped for your safety', 'تم استثناؤه لسلامتك'],
    ['Your conditions', 'حالتك الصحية'],
    ['Food and drink', 'الطعام والشراب'],
    ['Practical', 'عملياً'],
    ['Against your other medicines', 'مقابل أدويتك الأخرى'],
    ['Ask your pharmacist', 'اسأل الصيدلي'],
    ['Always confirm with your pharmacist.', 'تأكد دائماً مع الصيدلي.'],
    ['Good, none of the urgent signs. Here is what usually helps with a', 'جيد، لا توجد علامات خطرة. هذا ما يساعد عادة مع'],
    ['Okay, ', 'حسناً، '],
    ['Before I suggest anything, do any of these apply?', 'قبل أن أقترح شيئاً، هل ينطبق أي من هذه؟'],
    ['Reply with the numbers that apply, or "none".', 'أجب بالأرقام التي تنطبق، أو "لا شيء".'],
    ['Just say the numbers, or reply "none".', 'قل الأرقام فقط، أو أجب "لا شيء".'],
    ['Sorry, I want to be sure I understand. Do any of these apply to you?', 'عذراً، أريد التأكد من فهمي. هل ينطبق أي من هذه عليك؟'],
    ['Which doctor? Reply with a number.', 'أي طبيب؟ أجب برقم.'],
    ['Hi ', 'أهلاً '],
    ['Good morning', 'صباح الخير'],
    ['Good afternoon', 'مساء الخير'],
    ['Good evening', 'مساء الخير'],
    ['Still up', 'ما زلت مستيقظاً'],
    ['Coffee first, or shall we get straight to it?', 'قهوة أولاً، أم ندخل في الموضوع؟'],
    ['What can I do for you?', 'كيف أساعدك؟'],
    ['Long day? What do you need?', 'يوم طويل؟ ماذا تحتاج؟'],
    ['Late one. What is going on?', 'وقت متأخر. ما الأمر؟'],
    ['I have your record in front of me: conditions, allergies and the medicines you take. Ask about a medicine, or tell me a mild symptom.', 'سجلك أمامي: الأمراض والحساسية والأدوية التي تتناولها. اسأل عن دواء أو أخبرني بعرض بسيط.'],
    ['thinking...', 'أفكر...'],
    ['I stopped waiting for an answer. Check your connection, then tap Try again.', 'توقفت عن الانتظار. تحقق من اتصالك ثم اضغط حاول مرة أخرى.'],
    ['I could not get an answer just now. Tap Try again in a moment.', 'لم أستطع الحصول على إجابة الآن. اضغط حاول مرة أخرى بعد قليل.'],
    ['Could not reach the server.', 'تعذر الوصول إلى الخادم.'],
    ['The assistant did not answer in time.', 'لم يجب المساعد في الوقت المناسب.'],
    ['Your session ended. Sign in again.', 'انتهت جلستك. سجل الدخول مرة أخرى.'],
  ].sort((a, b) => b[0].length - a[0].length);

  const REVERSE = [['العربية', 'Arabic'], ['الإنجليزية', 'English']];

  /* Replace only when the whole string is made of known phrases (plus numbers
     and punctuation). A string the dictionary does not fully cover is left in
     English rather than being half-translated inside an English sentence. */
  function translateText(s) {
    const original = String(s == null ? '' : s);
    if (!original.trim()) return original;
    let out = original;
    for (const [en, ar] of AR) {
      if (out.indexOf(en) >= 0) out = out.split(en).join(ar);
    }
    if (out === original) return original;
    const rest = out.replace(/[\s\d.,:;!?'"()\-\/·•%+=&]/g, '');
    const leftoverLatin = (rest.match(/[A-Za-z]/g) || []).length;
    if (leftoverLatin > 0) return original;
    return out;
  }

  function walk(node) {
    const doc = node.ownerDocument || node;
    const tw = doc.createTreeWalker(node, 4 /* TEXT */, null);
    const texts = [];
    let n;
    while ((n = tw.nextNode())) {
      if (n.parentNode && /^(SCRIPT|STYLE)$/.test(n.parentNode.nodeName)) continue;
      if (n.nodeValue && n.nodeValue.trim()) texts.push(n);
    }
    for (const t of texts) {
      if (t.parentNode && t.parentNode.closest && t.parentNode.closest('#hvcap,[data-no-i18n]')) continue;
      t.nodeValue = translateText(t.nodeValue);
    }
    const all = node.querySelectorAll ? node.querySelectorAll('[placeholder],[title],[aria-label]') : [];
    for (const el of all) {
      if (el.closest && el.closest('#hvcap,[data-no-i18n]')) continue;
      for (const a of ['placeholder', 'title', 'aria-label']) {
        const v = el.getAttribute(a);
        if (v) el.setAttribute(a, translateText(v));
      }
    }
  }

  let applying = false;
  function apply(root) {
    const lang = get();
    const html = document.documentElement;
    html.setAttribute('lang', lang === 'ar' ? 'ar' : 'en');
    html.setAttribute('dir', lang === 'ar' ? 'rtl' : 'ltr');
    document.body.classList.toggle('rtl', lang === 'ar');
    if (lang !== 'ar' || applying) return;
    applying = true;
    try { walk(root || document.body); } catch (e) {} finally { applying = false; }
  }

  window.HVI18N = {
    lang: get,
    set: l => { set(l); apply(document.body); if (typeof render === 'function') { try { render(); } catch (e) {} } },
    apply: apply,
    translate: translateText,
    isArabic: () => get() === 'ar',
  };
  window.addEventListener('DOMContentLoaded', () => apply(document.body));
})();
