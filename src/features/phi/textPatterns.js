/**
 * Finds text that looks like PHI: dates, phone numbers, addresses, record numbers,
 * names and institutions.
 *
 * Used on file names and paths, free-text DICOM tags, NIfTI header strings and
 * the DICOM dump. It leans towards flagging: the curator dismisses a false alarm
 * in a keystroke, but PHI that goes unflagged may never be looked at.
 */

// Word edges for text like "smith_john_19670102.nii", where \b wouldn't see the
// underscore as an edge. A dot before a number means a decimal ("2.5-5-10").
const START = "(?<![A-Za-z0-9.])";
const END = "(?![A-Za-z0-9])";
// A date can run straight into its time: "2020-01-02T12:00:00".
const DATE_END = "(?:(?![A-Za-z0-9])|(?=T[0-9]))";
// Whole month words only: "Mark 5" and "decay 2020" aren't dates.
const MONTH_NAME =
  "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?![a-z])";
// With a day and a year, Spanish, French and German months too: "4 Junio 1967".
// An accent can also come as a mark after its letter, as in macOS file names.
const ANY_MONTH_NAME = `(?:${MONTH_NAME}|(?:enero|febrero|marzo|abril|mayo|junio|julio|agosto|sep?tiembre|octubre|noviembre|diciembre|janvier|f(?:[eé]|e\u0301)vrier|mars|avril|mai|juin|juillet|ao(?:[uû]|u\u0302)t|septembre|octobre|novembre|d(?:[eé]|e\u0301)cembre|januar|februar|m(?:[aä]|a\u0308)rz|juni|juli|oktober|dezember)(?![a-z]))`;
const MONTH_NUMBER = "(?:0?[1-9]|1[0-2])";
const DAY_NUMBER = "(?:0?[1-9]|[12][0-9]|3[01])";
const YEAR = "(?:19|20)[0-9]{2}";
// A capitalized word, and the same in capitals, for text that's all capitals.
const TITLE_WORD = "[A-Z][a-z][A-Za-z'-]*";
const UPPER_WORD = "[A-Z][A-Z'-]+";
// The first of two words, cut short, so that a long run of words joined by "-"
// or "'" isn't read again from every capital in it.
const FIRST_WORD = "[A-Z][a-z][A-Za-z'-]{0,40}";
// What can come just before a person's name. After "for", "by" or "per" a
// reason reads the same ("for Memory Loss"), and after "PT", which is also PET's
// modality code, a note does ("PT MOVED DURING SCAN"), so a name found there is
// weak.
const PERSON_LEAD =
  "(?<![A-Za-z])(?:[Pp]atient|PATIENT|[Pp]t|[Aa]ttn|ATTN|[Aa]ttending|ATTENDING)\\.?:?[ ]{1,3}";
const REASON_LEAD =
  "(?<![A-Za-z])(?:[Ff]or|FOR|[Bb]y|BY|[Pp]er|PER|PT)\\.?:?[ ]{1,3}";
// What can come just before a place.
const PLACE_LEAD = "(?<![A-Za-z])(?:[Aa]t|AT|[Ff]rom|FROM)[ ]{1,3}";
const STREET_TYPE =
  "(?:Street|St|Avenue|Ave|Road|Rd|Boulevard|Blvd|Drive|Dr|Lane|Ln|Court|Ct|Way|Place|Pl|Highway|Hwy|Parkway|Pkwy|Circle|Cir|Terrace|Ter|Trail|Trl|Square|Sq|Suite|Ste|Apt)";
const US_STATE =
  "(?:A[KLRZ]|C[AOT]|D[CE]|FL|GA|HI|I[ADLN]|K[SY]|LA|M[ADEINOST]|N[CDEHJMVY]|O[HKR]|PA|RI|S[CD]|T[NX]|UT|V[AT]|W[AIVY])";
const INSTITUTION_TYPE =
  "(?:Hospitals?|Medical Cent(?:er|re)|Med(?:ical)? Ctr|Clinics?|Health(?: System| Cent(?:er|re)|care| Care)?|Infirmary|Cancer Cent(?:er|re)|Cancer Institute|Imaging Cent(?:er|re)|Radiology(?: Associates| Group| Partners)?|Medical Group|School of Medicine|Medical School|University|College|Institute)";

// Words that imaging text uses all the time. They're too common to be taken for a
// name or a place when they sit where one could.
const IMAGING_WORDS = new Set(
  `head neck brain skull face facial orbit orbits sinus sinuses nasal maxillofacial
  mandible jaw temporal frontal parietal occipital pituitary sella cerebral
  cerebellar cerebellum cranial intracranial cervical thoracic lumbar lumbosacral
  sacral sacrum coccyx spine spinal cord chest thorax thoracoabdominal lung lungs
  pulmonary mediastinum mediastinal hilar cardiac heart coronary aorta aortic
  abdomen abdominal abd pelvis pelvic liver hepatic kidney kidneys renal adrenal
  adrenals pancreas pancreatic spleen splenic bowel colon colonic rectum rectal
  stomach gastric esophagus esophageal bladder prostate uterus uterine cervix ovary
  ovaries ovarian testes scrotum breast breasts mammary axilla axillary shoulder
  arm humerus elbow forearm wrist hand finger fingers thumb hip hips femur thigh
  knee knees leg legs tibia ankle foot feet toe toes extremity extremities limb
  limbs upper lower bone bones joint joints muscle muscles soft tissue tissues
  vessel vessels artery arteries arterial vein veins venous carotid vertebral iliac
  femoral popliteal runoff whole body neuro vascular lymph node nodes thyroid
  parathyroid salivary parotid tongue larynx pharynx throat ear ears eye eyes
  iac iacs tmj sma ivc svc lad rca lcx cabg tavr tavi avm tia pe dvt ms

  ct cta ctp ctv mr mri mra mrv mrcp pet spect nm us xr cr dx mg rf xa dsa ot sc
  fluoro fluoroscopy ultrasound sonogram sono echo echocardiogram angiogram
  angiography angio mammogram mammography mammo tomosynthesis tomo dbt radiograph
  radiography xray x-ray nuclear medicine radiology radiologic imaging image images
  screening diagnostic routine standard protocol protocols exam exams examination
  study studies series scan scans scanned scout localizer locator survey topogram
  scanogram surview recon reconstruction reconstructed reformat reformats reformatted
  mpr mip minip vrt volume rendering dose report summary screen save capture
  secondary derived processed original primary research clinical trial quality
  control phantom test service patient subject

  axial ax sagittal sag coronal cor oblique obl transverse tra trans lateral lat ap
  pa left right bilateral unilateral lt rt anterior posterior superior inferior
  medial prone supine decubitus erect upright standing weight bearing flexion
  extension view views first arms

  flair dwi adc swi gre spgr mprage fspgr tse fse se ir stir tirm vibe lava haste
  space cube bravo epi bold dti asl perfusion diffusion tractography spectroscopy
  mrs gradient spin inversion recovery fat sat saturation water phase opposed
  dynamic gated static cine multiphase fiesta trufi balanced ssfp propeller blade
  resolve flash starvibe twist tof time flight susceptibility map maps mapping
  turbo fast weighted sequence te tr ti fov tesla

  contrast enhanced enhancement unenhanced noncontrast non without with wo pre post
  delayed delay portal equilibrium bolus tracking gadolinium gad iodine oral iv
  intravenous rest stress peak end level iso isocenter origin center centre

  fdg psma gallium fluorine attenuation corrected correction ac nac uncorrected
  emission transmission list mode suv

  tumor tumour cancer mass masses nodule nodules lesion lesions stroke trauma
  infection fracture fractures follow followup baseline staging restaging preop
  postop biopsy surgery surgical radiation therapy planning treatment simulation sim
  oncology neurology cardiology hemorrhage aneurysm embolism dissection appendicitis
  stone stones calculus pain headache seizure sclerosis calcium score lobe lobes
  metastasis metastases mets tb covid pneumonia

  the and of for at by to in on no not new old second third high low long short thin
  thick small large fast slow sharp smooth window windows kernel filter iterative
  general central main total full partial complete initial final unknown other
  department dept hospital hospitals clinic clinics medical center cent university
  college institute health healthcare system group associates partners school ctr med
  ed er icu or osh cd dvd pacs tech technologist
  diag bilat unilat scrn pel pelv ext dig digital wwo
  dual energy helical sequential spiral pediatric adult child infant male female
  board project time point visit day week month year weeks months years cycle case
  cases data set results birth date identity telephone religious insurance mother
  institution coil lossy lossless compression compressed resampled
  resample registered registration subtraction subtracted motion uptake density
  densitometry composition myocardial emptying interventional musculoskeletal
  injection injury puncture replacement guidance guided modulation evaluation
  assessment procedure procedures performed requested order ordered acquisition
  acquired reference source target mask masked overlay fused fusion pixel matrix
  noise

  siemens ge philips toshiba canon hitachi fuji fujifilm agfa kodak carestream konica
  hologic varian elekta syngo somatom biograph discovery optima aquilion ingenuity
  brilliance signa achieva ingenia skyra prisma trio verio aera avanto espree symphony
  sonata lightspeed revolution vct definition force drive edge sensation emotion`.split(
    /\s+/,
  ),
);

const wordsIn = (text) => text.match(/[A-Za-z][A-Za-z'-]*/g) ?? [];
const isImagingWord = (word) => IMAGING_WORDS.has(word.toLowerCase());
const hasNoImagingWord = (text) => !wordsIn(text).some(isImagingWord);
const hasOtherWord = (text) => !wordsIn(text).every(isImagingWord);
const digitsWithoutPadding = (text) =>
  text.replace(/[^0-9]/g, "").replace(/^0+/, "").length;
// "AB123456" is a record number. "P00012" is a study's padded count.
const hasLongNumber = (text) => digitsWithoutPadding(text) >= 5;
// What can split a phone number's parts: "-", ".", " ", " - ", "/", "_" or a
// word processor's dash.
const PHONE_GAP = "(?:[ ]?[-\u2013\u2014][ ]?|[./_ ])";
// A phone number split by spaces alone, or by anything but "-" and ".", reads
// as often like a list of numbers ("SCAN 120 100 1500"), so it has to be a real
// North American one: its area code and exchange start with 2 to 9.
const NORTH_AMERICAN =
  /^(?:\+?1[^0-9]{0,3})?\(?[2-9][0-9]{2}\)?[^0-9]{0,3}[2-9]/;
const isPlausiblePhone = (match) =>
  (/[-.()]/.test(match) && !/[/_\u2013\u2014]|[ ]-[ ]/.test(match)) ||
  NORTH_AMERICAN.test(match);

// Two names after a lead word, capitalized ("Avery Quill", "Avery R. Quill") or in
// capitals ("AVERY QUILL"). The capital is looked for first: the lead word is
// slow to look back for at every character.
function namesAfter(lead, { weak }) {
  return [
    {
      kind: "name",
      source: `(?=[A-Z])(?<=${lead})${TITLE_WORD}(?:[ ]+[A-Z]\\.?)?[ ]+${TITLE_WORD}${END}`,
      accept: hasNoImagingWord,
      weak,
    },
    {
      kind: "name",
      source: `(?=[A-Z])(?<=${lead})${UPPER_WORD}[ ]+${UPPER_WORD}${END}`,
      accept: hasNoImagingWord,
      weak,
    },
  ];
}

// Most specific first: an earlier pattern's match wins over a later overlap. A
// pattern's `accept` gets the last word on a match the regex alone can't judge.
const PATTERNS = [
  {
    kind: "ssn",
    source: `${START}[0-9]{3}(?:-[0-9]{2}[- ]|[ ][0-9]{2}-)[0-9]{4}${END}`,
  },
  // With spaces alone, after an SSN's label ("SS#:", "S.S.N.", "Soc Sec -"), or
  // a bare "No." or "Number", or standing apart from other words and numbers.
  // The digits are looked for first: the label is slow to look back for at every
  // character.
  {
    kind: "ssn",
    source: `(?=[0-9]{3} [0-9]{2} [0-9]{4})(?<=(?<![A-Za-z])(?:s\\.?s\\.?n?|sec|security|no|num|number)\\.?[ ]?(?:[-:#=/_][ ]?){0,2}[ ]{0,3})[0-9]{3} [0-9]{2} [0-9]{4}${END}`,
    flags: "gi",
  },
  {
    kind: "ssn",
    source:
      "(?<![A-Za-z0-9.][ ]{0,3})[0-9]{3} [0-9]{2} [0-9]{4}(?![ ]{0,3}[A-Za-z0-9])",
  },
  // From the start of the run of characters an address can hold: in a long file
  // name that can be more than an address's own 64.
  {
    kind: "email",
    source: `(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]{1,255}@[A-Za-z0-9-]{1,63}\\.[A-Za-z0-9.-]{1,253}`,
  },
  {
    kind: "phone",
    source: `${START}(?:\\+?1[-. ]?)?\\(?[0-9]{3}\\)?${PHONE_GAP}?[0-9]{3}${PHONE_GAP}[0-9]{4}(?:[ ]?(?:x|ext\\.?)[ ]?[0-9]{1,6})?${END}`,
    accept: isPlausiblePhone,
  },
  // International: "+44 20 7946 0958".
  { kind: "phone", source: `\\+[0-9]{1,3}(?:[-. ]?[0-9]){7,12}${END}` },
  // Any number after a label, which the match takes in: "Tel 020 555 0100".
  {
    kind: "phone",
    source: `(?<![A-Za-z])(?:tel|telephone|phone|ph|fax|cell|mobile|mob|call|contact)\\.?[ ]?[:#]?[ ]{0,3}\\(?[0-9]{3}\\)?${PHONE_GAP}?[0-9]{3}${PHONE_GAP}[0-9]{4}${END}`,
    flags: "gi",
  },
  {
    kind: "identifier",
    source:
      "(?<![A-Za-z])(?:patient(?:'s)?[ _-]?(?:name|id)|pt[ _-]?name|dob|d\\.o\\.b\\.?|birth[ _-]?date|date[ _-]of[ _-]birth|mrn|mr(?=[ ]?#)[ ]?|medical[ _-]record|ssn|acc(?:ession)?[ _-]?(?:no|num|number|#)?|name)[ ]*[:#=][ ]*[^ ,;]*",
    flags: "gi",
  },
  // The same with no punctuation, if what follows has a digit: "MRN 12345".
  {
    kind: "identifier",
    source:
      "(?<![A-Za-z])(?:mrn|ssn|patient[ _-]?id|pt[ _-]?id|accession(?:[ _-]?(?:no|num|number))?|acc[ _-]?(?:no|num|number))[ _-]+[A-Za-z0-9-]{0,32}[0-9][A-Za-z0-9-]{0,32}",
    flags: "gi",
  },
  // A short label with a mark after it: "ID# 44719", "Chart: 44719".
  {
    kind: "identifier",
    source:
      "(?<![A-Za-z])(?:id|pt|chart|acct|account|record|case|mr[ ]?no\\.?)[ ]*[:#][ ]*[A-Za-z0-9-]{0,32}[0-9][A-Za-z0-9-]{0,32}",
    flags: "gi",
  },
  // The same with "No." for a mark, or none, before a number of four digits or
  // more: "ID 44719", "Record No 44719", "MR No. 44719", "Patient # 44719". Not
  // another word's ID: "Coil ID 1234".
  {
    kind: "identifier",
    source:
      "(?<![A-Za-z][ _-]?)(?:(?:id|chart|acct|account|record)(?:[ ]?(?:no|num|number)\\.?)?[ ]*(?:[:#][ ]*)?|(?:mr|patient)(?:[ ]?(?:no|num|number)\\.?[ ]*(?:[:#][ ]*)?|[ ]*[:#][ ]*))[0-9](?:-?[0-9]){3,}(?![A-Za-z0-9])",
    flags: "gi",
    // "Acct 0000" is a blank.
    accept: (match) => /[1-9]/.test(match),
  },
  {
    kind: "date",
    source: `${START}${YEAR}[-/._]${MONTH_NUMBER}[-/._]${DAY_NUMBER}${DATE_END}`,
  },
  // Dots only with a four-digit year: "1.2.30" is far more often a version or
  // a spacing than a date.
  {
    kind: "date",
    source: `${START}${MONTH_NUMBER}[-/]${DAY_NUMBER}[-/](?:${YEAR}|[0-9]{2})${END}`,
  },
  // Underscores only with a four-digit year: "run_01_02_03" is numbering.
  {
    kind: "date",
    source: `${START}${MONTH_NUMBER}_${DAY_NUMBER}_${YEAR}${END}`,
  },
  // Day first, as many countries write it. With a four-digit year: "12/03/19" is
  // already a date above, whichever way round it's read.
  {
    kind: "date",
    source: `${START}${DAY_NUMBER}[-/._]${MONTH_NUMBER}[-/._]${YEAR}${END}`,
  },
  // With a two-digit year, only a day that can't be a month: "25/12/70".
  {
    kind: "date",
    source: `${START}(?:1[3-9]|2[0-9]|3[01])[-/]${MONTH_NUMBER}[-/][0-9]{2}${END}`,
  },
  {
    kind: "date",
    source: `${START}${MONTH_NUMBER}\\.${DAY_NUMBER}\\.${YEAR}${END}`,
  },
  // A run of digits, perhaps with the time on the end: "20200102120000".
  {
    kind: "date",
    source: `${START}${YEAR}(?:0[1-9]|1[0-2])(?:0[1-9]|[12][0-9]|3[01])(?:[0-2][0-9][0-5][0-9](?:[0-5][0-9])?)?${DATE_END}`,
  },
  // "4 Jan 2021", "4th of January '21", "4 de junio de 1967", "January 4th, 2021".
  {
    kind: "date",
    source: `${START}${DAY_NUMBER}(?:st|nd|rd|th)?(?:[ ](?:of|de)[ ]|[- ]?)${ANY_MONTH_NAME}(?:[ ]de[ ]|[-, ]*)(?:${YEAR}|'?[0-9]{2})${END}`,
    flags: "gi",
  },
  {
    kind: "date",
    source: `(?<![A-Za-z])${ANY_MONTH_NAME}\\.?[- ]${DAY_NUMBER}(?:st|nd|rd|th)?,?[- ](?:${YEAR}|'?[0-9]{2})${END}`,
    flags: "gi",
  },
  // A month and a year narrow a date as much as a birth date needs: "Jan 1967",
  // "Jan '67". A year alone isn't PHI, and "OCT 12" or "MAR 3" may be a
  // technique rather than a day.
  {
    kind: "date",
    source: `(?<![A-Za-z])${MONTH_NAME}\\.?[-/, ]*(?:${YEAR}|'[0-9]{2})${END}`,
    flags: "gi",
  },
  { kind: "date", source: `${START}${MONTH_NUMBER}[-/]${YEAR}${END}` },
  { kind: "date", source: `${START}${YEAR}-(?:0[1-9]|1[0-2])${END}` },
  // A street, with its number: "12 Elm Tree Road", "12 ELM ST".
  {
    kind: "address",
    source: `${START}[0-9]{1,6}[ ]+(?:[A-Z][A-Za-z'.-]*[ ]+){1,4}${STREET_TYPE}\\b`,
    accept: hasOtherWord,
  },
  {
    kind: "address",
    source: `${START}[0-9]{1,6}[ ]+(?:${UPPER_WORD}[ ]+){1,4}(?:STREET|ST|AVENUE|AVE|ROAD|RD|BOULEVARD|BLVD|DRIVE|LANE|LN|COURT|HIGHWAY|HWY|PARKWAY|PKWY|SUITE|STE|APT)\\b`,
    accept: hasOtherWord,
  },
  // A numbered street, "1200 5th Ave", and a PO box.
  {
    kind: "address",
    source: `${START}[0-9]{1,6}[ ]+(?:[NSEW]\\.?[ ]+)?[0-9]{1,3}(?:st|nd|rd|th)[ ]+${STREET_TYPE}\\b`,
  },
  {
    kind: "address",
    source: "(?<![A-Za-z])P\\.?[ ]?O\\.?[ ]+Box[ ]+[0-9]+",
    flags: "gi",
  },
  // A town with its state and ZIP code: "Little Rock, AR 72205".
  {
    kind: "address",
    source: `(?<![A-Za-z.'-])[A-Za-z][A-Za-z.'-]*,?[ ]+${US_STATE}[ ]+[0-9]{5}(?:-[0-9]{4})?${END}`,
    accept: hasOtherWord,
  },
  // "Dr." and "Mr." but not "DR CHEST", "MR BRAIN" or "Mr Brain", where they name a
  // modality ("Prof" never does). With an initial or two: "Dr R. Quill", "Dr.
  // J.R. Quill". The honorific's own dot vouches, and so does one initial that
  // can't be a side or a spine level: "Dr J. Long" is a name, "Mr L. Spine" isn't.
  {
    kind: "name",
    source:
      "(?<![A-Za-z])(?:Dr|Mr|Mrs|Ms|Prof)\\.?[ ]+(?:[A-Z]\\.[ ]?){0,2}[A-Z][A-Za-z'-]+",
    accept: (match) =>
      /^(?:[A-Za-z]+\.|Prof)/.test(match) ||
      /^[A-Za-z]+[ ]+(?![CLRT]\.)[A-Z]\.[ ]?[A-Z][A-Za-z'-]+$/.test(match) ||
      !isImagingWord(match.split(/[ .]+/).at(-1)),
  },
  // In capitals, only with the dot: "DR. R. QUILL". An initial is no word of its
  // own: "MR. T. BRAIN" is still a modality.
  {
    kind: "name",
    source:
      "(?<![A-Za-z])(?:DR|MR|MRS|MS|PROF)\\.[ ]*(?:[A-Z]\\.[ ]?){0,2}[A-Z][A-Za-z'-]+",
    accept: (match) => hasOtherWord(match.replace(/\b[A-Z]\./g, "")),
  },
  // A DICOM person name: "DOE^JOHN". Scanners use the caret for protocols too, with
  // imaging words or a digit on the end: "Chest^Routine", "Xcel Grid^Std2". Only
  // the family and given names are judged: a title after them can be an imaging
  // word ("QUILL^ZEBULON^^MR").
  {
    kind: "name",
    source:
      "(?<![A-Za-z'-])[A-Za-z][A-Za-z'-]*\\^[A-Za-z][A-Za-z'^-]*(?![A-Za-z0-9])",
    accept: (match) => hasNoImagingWord(match.split("^").slice(0, 2).join(" ")),
  },
  // Two names after a word that leads to a person: "Patient Avery Quill",
  // capitalized or in capitals. After "for", "by", "per" or "PT" they come after
  // the patterns below, which are surer: "by Avery K. Quill" is "K. Quill".
  ...namesAfter(PERSON_LEAD, { weak: false }),
  // Family name first: "Quill, Avery". Not in capitals, where a comma more often
  // separates study words. A listed name in capitals is still caught below.
  {
    kind: "name",
    source: `(?<![A-Za-z])${FIRST_WORD},[ ]*${TITLE_WORD}${END}`,
    accept: hasNoImagingWord,
  },
  // An initial and a family name: "A. Quill". R. and L. as often say which side
  // ("R. Clavicle"), so there it's weak.
  {
    kind: "name",
    source: `(?<![A-Za-z.])(?![RL]\\.)[A-Z]\\.[ ]?${TITLE_WORD}${END}`,
    accept: hasNoImagingWord,
  },
  ...namesAfter(REASON_LEAD, { weak: true }),
  {
    kind: "name",
    source: `(?<![A-Za-z.])[RL]\\.[ ]?${TITLE_WORD}${END}`,
    accept: hasNoImagingWord,
    weak: true,
  },
  // A named institution: "Mercy General Hospital", "University of Avalon".
  {
    kind: "institution",
    source: `(?<![A-Za-z'-])(?:${TITLE_WORD}[ ]+){1,5}${INSTITUTION_TYPE}${END}`,
    accept: hasOtherWord,
  },
  {
    kind: "institution",
    source: `(?<![A-Za-z'-])(?:${UPPER_WORD}[ ]+){1,5}(?:${INSTITUTION_TYPE.toUpperCase()})${END}`,
    accept: hasOtherWord,
  },
  {
    kind: "institution",
    source: `(?:University|Hospital|Institute|College)[ ]+of[ ]+(?:the[ ]+)?${TITLE_WORD}`,
    accept: hasOtherWord,
  },
  {
    kind: "institution",
    source: `(?:UNIVERSITY|HOSPITAL|INSTITUTE|COLLEGE)[ ]+OF[ ]+(?:THE[ ]+)?${UPPER_WORD}`,
    accept: hasOtherWord,
  },
  // Somewhere the exam came from: "at AVALON", "at Mercy General".
  {
    kind: "institution",
    source: `(?<=${PLACE_LEAD})${UPPER_WORD}${END}`,
    accept: hasOtherWord,
  },
  {
    kind: "institution",
    source: `(?<=${PLACE_LEAD})${TITLE_WORD}(?:[ ]+${TITLE_WORD})*${END}`,
    accept: hasOtherWord,
  },
  // Only possible, and last, so that a surer reading of the same digits wins
  // ("Pt# 123 45 6789"): spaced like an SSN after any other word ("Patient 123 45
  // 6789", but also "b 100 50 1000"), and spaced like a phone number with a trunk
  // "0", as outside North America ("020 555 0100", but also "Kernel 020 300
  // 1000").
  {
    kind: "ssn",
    source: `${START}[0-9]{3} [0-9]{2} [0-9]{4}${END}`,
    weak: true,
  },
  {
    kind: "phone",
    source: `${START}0[0-9]{2} [0-9]{3} [0-9]{4}${END}`,
    weak: true,
  },
  { kind: "number", source: `${START}[0-9]{7,12}${END}` },
  // A record number with letters on the front: "M1234567", "AB123456".
  {
    kind: "number",
    source: `${START}[A-Za-z]{1,3}[0-9]{5,12}${END}`,
    accept: hasLongNumber,
  },
].map(({ kind, source, flags = "g", accept, weak = false }) => ({
  kind,
  regex: new RegExp(source, flags),
  accept,
  weak,
}));

// A dotted run of numbers is a UID or a version: only a labelled identifier in it
// counts.
const UID_PATTERN = /(?<![0-9.])[0-9]+(?:\.[0-9]+){3,}/g;

// Common names, to catch "JOHN SMITH" and "smith_john.nii", which have no other
// tell. Anything that is also an imaging or everyday word (Mark, Ray, Max, Will,
// Grace, Rose, May, Art, Dawn, Brown, White, Young, Long, Dixon) is left out on
// purpose: they would flag ordinary series descriptions on every exam.
const FIRST_NAMES = new Set(
  `james john robert michael william david richard joseph thomas charles
  christopher daniel matthew anthony donald steven paul andrew joshua kenneth
  kevin brian george edward ronald timothy jason jeffrey ryan jacob gary nicholas
  eric jonathan stephen larry justin scott brandon benjamin samuel gregory
  alexander patrick raymond dennis jerry tyler aaron jose adam nathan henry
  douglas zachary peter kyle walter ethan jeremy harold keith roger noah gerald
  carl terry sean austin arthur lawrence jesse dylan bryan jordan billy
  albert willie gabriel logan alan juan wayne ralph randy eugene vincent russell
  elijah louis bobby philip johnny carlos miguel luis antonio mohammed muhammad
  ahmed mary patricia jennifer linda elizabeth barbara susan jessica sarah karen
  lisa nancy betty margaret sandra ashley kimberly emily donna michelle carol
  amanda dorothy melissa deborah stephanie rebecca sharon laura cynthia kathleen
  angela shirley anna brenda pamela emma nicole helen samantha katherine
  christine debra rachel carolyn janet catherine maria heather diane ruth julie
  olivia joyce virginia victoria kelly lauren christina joan evelyn judith megan
  andrea cheryl hannah jacqueline martha gloria teresa sara madison frances
  kathryn janice jean abigail alice julia judy sophia denise danielle marilyn
  beverly isabella theresa diana natalie brittany charlotte marie kayla alexis
  lori fatima
  abraham adrian alberto alejandro alex alfred alfredo allan allen alvin andre andres
  andy angelo armando arnold arturo barry ben benny bernard bert brad bradley brady
  brendan brent brett caleb calvin cameron cecil cedric chad charlie chester chris
  christian clarence clark claude clayton clifford clifton clint clinton clyde cody
  colin connor conrad corey cory craig curtis dale damian damon dan danny darin
  darrell darren darryl daryl dave derek derrick devin dominic donovan doug duane
  dustin dwayne dwight earl eddie edgar edmund eduardo edwin elias elliot elliott
  elmer emanuel emilio emmanuel enrique erik ernest ernesto esteban evan everett
  fabian felipe felix fernando floyd francis francisco franklin fred freddie
  frederick garrett gavin gerard gerardo gilbert gilberto glenn gordon graham greg
  guillermo gustavo harvey hector herbert herman howard hugh hugo ian ignacio irving
  isaac ismael israel ivan jack jaime jake jamal jared javier jay jeffery jeff jerome
  jimmy jim joe joel joey johnathan johnnie jon jonathon jorge josh julian julio
  julius karl ken kendall kenny kent kirk kristopher kurt lamar lee leo leon leonard
  leonardo leroy leslie lester lewis lionel lloyd lonnie lorenzo lucas luke lyle
  malcolm manuel marc marcel marco marcos marcus mario marion marlon marshall martin
  marty marvin mathew matt maurice mauricio melvin micah mike mickey mitchell mohamed
  mohammad morgan morris moses myron nathaniel neal neil nelson nestor noel norman
  oliver omar orlando oscar otis owen pablo pedro percy perry pete phil phillip
  pierre preston quentin rafael ramiro ramon randal randall randolph raul reginald
  rene reuben ricardo rick ricky rickey rodney rodolfo rodrigo rogelio roland rolando
  ronnie ross ruben rudolph rudy rufus salvador sammy santiago saul sergio seth shane
  shannon shaun shawn sheldon sherman sidney simon spencer stanley stefan stephan
  steve stuart sylvester terrance terrence theodore tommy toby todd tomas tony tracy
  travis trevor troy tyrone vernon vicente victor virgil wallace warren wendell
  wesley wilbert wilbur wilfred willard wilson winston xavier zack
  abby adele adrienne agnes aileen aimee alana alberta alexa alexandra alexandria
  alicia alison allison alma alyssa amelia amy anita ann annabelle anne annette
  annie antoinette arlene audrey bernadette bernice bertha bessie beth bethany bette
  bianca blanca bonnie brandi bridget brooke caitlin camille candace candice carla
  carmen carole caroline carrie casey cassandra cathy cecilia celia chelsea christie
  christy cindy claire clara claudia colleen connie constance courtney cristina dana
  darlene deanna debbie delia delores dolores desiree dianne dina dora doreen doris
  edith edna eileen elaine eleanor elena elisa elise ella ellen elsie emilia erica
  erika erin esther estelle ethel eunice evangeline faye felicia fiona florence gail
  gabriela gabrielle gayle genevieve georgia geraldine gertrude gina gladys glenda
  gwendolyn hazel heidi henrietta hilda holly ingrid irene irma isabel isabelle
  jackie jaclyn jamie jana jane janelle janine jasmine jeanette jeanne jeannie jenna
  jenny jessie jill jillian joann joanna joanne jocelyn jodi jodie johanna jolene
  josephine juanita juliana julianne juliet justine kaitlyn kara karin karla kate
  katelyn katharine kathy katie katrina kaye kendra kerry kirsten krista kristen
  kristin kristina kristine kristy krystal lacey lana latoya laurie leah leila lena
  leona leticia lillian lillie lindsay lindsey liz liza lois lola lora lorena lorene
  loretta lorraine louise lucia lucille lucy luz lydia lynda lynette lynn lynne mabel
  mae maggie mandy marcella marcia margarita margie marguerite mariah marian marianne
  maribel marina marjorie marlene marsha maryann maureen mavis maxine meagan meghan
  melanie melinda mercedes meredith michele mildred millie mindy minnie miranda
  miriam molly mona monica monique muriel myra myrtle nadia nadine naomi natasha
  nellie nina nora norma olga opal patsy patti patty paula paulette pauline peggy
  phyllis priscilla rachael ramona raquel regina renee rhonda rita roberta robin
  robyn rochelle rosa rosalie rosemary rosie roxanne sabrina sally savannah
  selena serena shana shari sharlene shawna sheila shelby shelia shelley shelly sheri
  sherri sherry sheryl silvia sofia sonia sonja sonya sophie stacey stacy stella
  susana susanne susie suzanne sylvia tabitha tamara tami tammy tania tanya tara
  taylor tessa thelma tiffany tina toni tonya traci tracey tricia trisha valerie
  vanessa velma vera verna veronica vicki vickie vicky viola vivian wanda wendy
  whitney wilma yolanda yvette yvonne zoe
  wei jing ming hui yan ying xin hong ping lei hao hiroshi takashi kenji yuki
  akira sanjay rajesh ravi amit anil sunil vijay deepak ashok priya anjali pooja neha
  sunita ahmad abdul hassan hussein ibrahim khalid mahmoud mustafa yusuf amina aisha
  layla`.split(/\s+/),
);

const FAMILY_NAMES = new Set(
  `smith johnson williams jones garcia miller davis rodriguez martinez hernandez
  lopez gonzalez gonzales wilson anderson thomas taylor moore jackson martin
  thompson harris sanchez clark ramirez lewis robinson walker allen wright torres
  nguyen flores adams nelson baker rivera campbell mitchell carter roberts gomez
  phillips evans turner diaz parker cruz edwards collins reyes stewart morris
  morales murphy rogers gutierrez ortiz morgan cooper peterson bailey reed kelly
  howard ramos kim cox richardson watson brooks chavez bennett mendoza ruiz hughes
  alvarez castillo sanders patel myers ross foster jimenez powell jenkins perry
  russell sullivan coleman butler henderson barnes fisher vasquez simmons romero
  jordan patterson alexander hamilton graham reynolds griffin wallace moreno hayes
  bryant herrera gibson ellis tran medina aguilar stevens murray castro marshall
  owens harrison fernandez mcdonald washington kennedy vargas henry chen freeman
  webb tucker guzman crawford olson porter gordon mendez silva shaw snyder mason
  munoz hicks holmes palmer wagner robertson nichols boyd weaver daniels ferguson
  hawkins dunn perkins hudson spencer gardner stephens payne matthews arnold
  watkins carroll duncan cunningham andrews harper riley armstrong carpenter
  greene elliott chapman oliver montgomery richards williamson johnston meyer
  mccoy howell morrison hansen harvey burton wheeler schmidt bradley lawrence
  lynch gilbert garrett welch larson frazier burke hanson bowman fowler schneider
  mueller weber fischer becker koch bauer klein schultz hoffmann hoffman wang
  zhang liu yang huang zhao zhou liang zheng xiao deng feng cheng jiang shen guo
  gao luo zhu choi jung kang yoon jang pham hoang phan dang bui ngo duong
  singh kumar sharma gupta shah khan reddy mehta verma joshi nair iyer ahmed
  hussain mansour haddad khalil rahman salazar rojas soto delgado pena rios
  alvarado sandoval contreras valdez guerrero ortega estrada nunez maldonado vega
  santos fuentes carrillo cabrera campos lara dominguez figueroa acosta molina
  espinoza trevino pacheco velasquez cortez marquez cervantes ochoa bates beck
  blair bowen boyle bradford brennan briggs bryan buchanan burgess byrd cain
  cameron carlson carr carson casey chandler christensen clayton cochran cohen
  conner conrad conway copeland craig cummings curtis dalton daniel davidson
  dawson decker dennis dickerson dodson donovan doyle drake dudley duffy duke dyer
  eaton erickson everett farrell faulkner fitzgerald fleming flynn francis
  franklin frederick fritz gallagher gentry glover goodman goodwin gregory
  griffith hahn hale haley hammond hancock hardin harmon harrington hartman
  hatfield haynes hebert hendricks hensley herman hess higgins hobbs hodges hogan
  holt hopkins horton houston howe hubbard huber huff humphrey hurst hutchinson
  ingram irwin jacobs jacobson jefferson jennings jensen johns joseph joyce kane
  kaufman keith keller kemp kent kerr kirby kline knapp knowles knox kramer
  lambert lang lindsey livingston lloyd logan lowe lowery lucas lyons mack malone
  mann manning mathews maxwell mayer maynard mcbride mccarthy mccormick mcdaniel
  mcgee mcintosh mckay mckenzie mckinney mclaughlin mcmillan mcneil melton mercer
  merritt meyers michael middleton monroe moody mooney moran morrow moses mullins
  navarro neal newman nielsen noel nolan norman norris norton oconnor odonnell
  oneal oneill orr osborne owen padilla parrish parsons patrick paul pearson peck
  pennington petersen peters phelps pittman pollard poole potter pratt preston
  pruitt pugh quinn ramsey randall randolph rasmussen ratliff reese reeves rhodes
  richard richmond robbins roberson rocha rollins rosales rosario rosen rowe
  rowland roy russo rutledge sampson santana saunders sawyer schaefer schroeder
  schwartz scott sears sellers serrano sexton shaffer shannon sharpe shelton
  shepard shepherd sheppard sherman sinclair skinner slater sloan solis sosa
  stafford stanley steele stein stephenson stokes strickland stuart sutton swanson
  sweeney talley tanner tate terrell terry thornton todd townsend trujillo tyler
  underwood valencia vance vaughan vaughn vincent walsh walters walton warner
  warren weiss wiggins wilcox wilder wiley wilkins wilkinson witt wolfe wong
  woodard woodward wyatt yates zimmerman`.split(/\s+/),
);

// Accented letters too: "José García" is on the lists as "jose garcia".
const WORD_PATTERN = /[A-Za-z\u00C0-\u024F][A-Za-z\u00C0-\u024F'-]*/g;

const isListedName = (word) => FIRST_NAMES.has(word) || FAMILY_NAMES.has(word);
// "José" as "jose", "O'Connor" as "oconnor", "Garcia's" as "garcia".
const listKey = (part) =>
  part
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/'s$/i, "")
    .replace(/'/g, "")
    .toLowerCase();

// A family name with one of these after it is an eponym, not a person: "Baker
// cyst", "Jones fracture", "Harris view". If it's a first name too, it's still a
// possible name: "Kelly grade", but also "Taylor view". Not words a person's name
// comes before as easily: "Smith test", "Kelly protocol".
const EPONYM_NOUNS = new Set(
  `fracture fractures fx view views projection cyst cysts syndrome disease sign
  maneuver lesion tear pouch ligament classification grade scale score criteria
  malformation tumor tumour lymphoma sarcoma palsy neuroma line lines angle
  notch bucky`.split(/\s+/),
);
// Sticky, so a long text isn't copied once for every name in it. Spaces only:
// in "smith_test.nii" the name is a person's. A whole word: "sign-off" isn't
// "sign".
const NEXT_WORD = /[ ]+([A-Za-z]+)(?![A-Za-z'-])/y;

function isEponymEndingAt(text, end) {
  NEXT_WORD.lastIndex = end;
  const next = NEXT_WORD.exec(text)?.[1];
  return next !== undefined && EPONYM_NOUNS.has(next.toLowerCase());
}

function listedNameMatches(text) {
  const matches = [];
  for (const { 0: word, index } of text.matchAll(WORD_PATTERN)) {
    // Each part of a hyphenated word on its own: "smith-john".
    let partStart = index;
    for (const part of word.split("-")) {
      const end = partStart + part.length;
      const key = listKey(part);
      const isEponym = FAMILY_NAMES.has(key) && isEponymEndingAt(text, end);
      const isPossible = isEponym && FIRST_NAMES.has(key);
      if (isListedName(key) && (!isEponym || isPossible)) {
        const match = { kind: "name", start: partStart, end };
        if (isPossible) match.weak = true;
        matches.push(match);
      }
      partStart += part.length + 1;
    }
  }
  return matches;
}

// Which characters some matches cover, so that checking a new match for overlap
// costs its own length and not a look at every match found so far.
function cover(covered, { start, end }) {
  covered.fill(1, start, end);
}

function coverOf(length, ranges) {
  const covered = new Uint8Array(length);
  for (const range of ranges) cover(covered, range);
  return covered;
}

function isCovered(covered, { start, end }) {
  for (let i = start; i < end; i += 1) if (covered[i]) return true;
  return false;
}

// A pattern marked weak finds only a possible name, unless a word of it is on
// the lists, as read in the whole text: "for John Smith" is as likely as "John
// Smith", and "for Avery García" as "García", but "R. Baker Cyst" is an eponym.
function patternMatches(text, { kind, regex, accept, weak }, listedAt) {
  const matches = [];
  for (const match of text.matchAll(regex)) {
    if (accept && !accept(match[0])) continue;
    const found = {
      kind,
      start: match.index,
      end: match.index + match[0].length,
    };
    if (weak && !isCovered(listedAt, found)) found.weak = true;
    matches.push(found);
  }
  return matches;
}

function uidRanges(text) {
  return [...text.matchAll(UID_PATTERN)].map((match) => ({
    start: match.index,
    end: match.index + match[0].length,
  }));
}

function matchesIn(text) {
  const listed = listedNameMatches(text);
  const listedAt = coverOf(
    text.length,
    listed.filter(({ weak }) => !weak),
  );
  const uids = coverOf(text.length, uidRanges(text));
  const taken = new Uint8Array(text.length);
  const found = [];
  const keep = (match) => {
    found.push(match);
    cover(taken, match);
  };
  for (const pattern of PATTERNS) {
    for (const match of patternMatches(text, pattern, listedAt)) {
      const isUidPart = pattern.kind !== "identifier" && isCovered(uids, match);
      if (!isUidPart && !isCovered(taken, match)) keep(match);
    }
  }
  for (const match of listed) {
    if (!isCovered(taken, match)) keep(match);
  }
  return found.sort((a, b) => a.start - b.start);
}

// A series repeats the same few values in every file's header, and headers are read
// on the main thread, so each value is only worked out once in a while. A DICOM dump
// can be one huge text, and isn't worth keeping.
const MAX_REMEMBERED_TEXTS = 500;
const MAX_REMEMBERED_LENGTH = 1024;
const rememberedMatches = new Map();

/**
 * Text in `text` that looks like PHI, in reading order and never overlapping.
 *
 * @param {string} text
 * @returns {{kind: string, start: number, end: number, weak?: boolean}[]} `kind`
 *   is one of ssn, email, phone, identifier, date, address, name, institution or
 *   number; `weak` makes it only possible
 */
export function findPhiInText(text) {
  if (!text) return [];
  if (text.length > MAX_REMEMBERED_LENGTH) return matchesIn(text);
  const remembered = rememberedMatches.get(text);
  if (remembered) return remembered;
  if (rememberedMatches.size >= MAX_REMEMBERED_TEXTS) rememberedMatches.clear();
  const found = matchesIn(text);
  rememberedMatches.set(text, found);
  return found;
}

// What de-identification tools put in place of a patient's ID: a word that says
// so, and a count.
const ANONYMIZER_CODE =
  /^(?:anon(?:ymous|ymi[sz]ed)?|de-?id(?:ent(?:ified)?)?|pseudo(?:nym)?|subj(?:ect)?|study|trial|research|phantom|test|case)[-_ ]?[0-9]+$/i;

/**
 * Whether a patient's ID reads as a hospital's record number and not a study's
 * code. A study's code has letters in parts of its own and usually a padded count
 * ("AR-00012", "TCGA-02-0001", "ABC-19-XY-00042", "P00012"). A record number is
 * one long run of digits, perhaps split up or with letters stuck to it or set
 * apart ("1234567", "12-345678", "M1234567", "AB123456", "1234567X",
 * "H-1234567"). An anonymizer's own code isn't ("ANON12345", "SUBJ-0012345").
 *
 * @param {string} value
 * @returns {boolean}
 */
export function looksLikeRecordNumber(value) {
  if (ANONYMIZER_CODE.test(value)) return false;
  if (/^[0-9]{6,}$/.test(value)) return true;
  if (/^[0-9]+(?:[-/ ][0-9]+)+$/.test(value)) {
    return digitsWithoutPadding(value) >= 6;
  }
  if (
    /^(?:[A-Za-z]{1,6}[-_ ][0-9]{7,}|[0-9]{7,}[-_ ][A-Za-z]{1,6})$/.test(value)
  ) {
    return hasLongNumber(value);
  }
  return (
    (/^[A-Za-z]{1,4}[0-9]+$/.test(value) ||
      /^[0-9]+[A-Za-z]{1,3}$/.test(value)) &&
    hasLongNumber(value)
  );
}

// Two capitalized words in a row, neither one that imaging text uses all the time:
// a name that isn't on the lists. Too loose for the DICOM dump, whose labels look
// just like this. In capitals it would flag one exam in ten, so it's left out.
// Found with a lookahead so that "Chest Zebulon Quill" tries the last two words as
// well as the first two. Anatomy and device names look the same ("Rotator Cuff",
// "Magnetom Vida"), so on its own it's only a possible name.
const NAME_PAIR = new RegExp(
  `(?<![A-Za-z0-9_^.-])(?=(${FIRST_WORD}[ ]+${TITLE_WORD})${END})`,
  "g",
);

function namePairMatches(text) {
  const matches = [];
  for (const { 1: pair, index } of text.matchAll(NAME_PAIR)) {
    if (hasNoImagingWord(pair)) {
      matches.push({
        kind: "name",
        start: index,
        end: index + pair.length,
        weak: true,
      });
    }
  }
  return matches;
}

/**
 * findPhiInText for text someone typed, such as a description or a comment.
 *
 * @param {string} text
 * @returns {{kind: string, start: number, end: number, weak?: boolean}[]} see
 *   findPhiInText
 */
export function findPhiInFreeText(text) {
  const found = [...findPhiInText(text)];
  const taken = coverOf(text.length, found);
  for (const match of namePairMatches(text)) {
    if (!isCovered(taken, match)) {
      found.push(match);
      cover(taken, match);
    }
  }
  return found.sort((a, b) => a.start - b.start);
}

// What each kind of match is called in the panel and tooltips.
const KIND_LABELS = {
  ssn: "a Social Security number",
  email: "an email address",
  phone: "a phone number",
  identifier: "a labelled identifier",
  date: "a date",
  address: "an address",
  name: "a name",
  institution: "an institution",
  number: "a record number",
};

/**
 * Describes matches for a curator: "Looks like a date and a name".
 *
 * @param {{kind: string}[]} matches from findPhiInText
 * @returns {string}
 */
export function describeMatches(matches) {
  const labels = [...new Set(matches.map(({ kind }) => KIND_LABELS[kind]))];
  if (labels.length === 0) return "";
  if (labels.length === 1) return `Looks like ${labels[0]}`;
  const last = labels.pop();
  return `Looks like ${labels.join(", ")} and ${last}`;
}

// How strongly a match suggests PHI. Dates and numbers turn up in innocent text
// more often than a name or an SSN does, and so do the weak shapes: two
// capitalized words, a name after "for", "R. Clavicle", "b 100 50 1000".
const STRONG_KINDS = new Set([
  "ssn",
  "email",
  "phone",
  "identifier",
  "address",
  "name",
]);

/**
 * @param {{kind: string, weak?: boolean}[]} matches from findPhiInText
 * @returns {"likely" | "possible"}
 */
export function severityOfMatches(matches) {
  return matches.some(({ kind, weak }) => STRONG_KINDS.has(kind) && !weak)
    ? "likely"
    : "possible";
}

/**
 * A short, stable fingerprint of a value (cyrb53), for finding ids. It isn't
 * secret: a short value, like a date or a record number, can be found again by
 * trying every candidate. phiDecisions.js saves decisions under these ids, so
 * treat its storage as holding PHI.
 *
 * @param {string} value
 * @returns {string}
 */
export function fingerprint(value) {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    h1 = Math.imul(h1 ^ code, 2654435761);
    h2 = Math.imul(h2 ^ code, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const hash = 4294967296 * (2097151 & h2) + (h1 >>> 0);
  return hash.toString(36);
}
