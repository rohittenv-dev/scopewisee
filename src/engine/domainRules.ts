import type { ProjectDomain } from './domainDetector';
import type { Rule } from './rules';

export interface DomainRule extends Rule {
  domain?: ProjectDomain;
  /** Restrict extraction to when this rule's domain (or one of `alsoForDomains`) is detected. */
  requiresDomainMatch?: boolean;
  alsoForDomains?: ProjectDomain[];
  /** Suppresses generic overlapping items whose match span lies inside this rule's match span. */
  subsumesFactTitles?: string[];
  /** Do not emit if an existing FACT_RULES item overlaps this match span with one of these titles. */
  skipIfOverlapsFactTitles?: string[];
  /** Custom guard against false-positive local matches inside a clause. */
  excludeMatch?: (clauseText: string, localStart: number, localEnd: number) => boolean;
}

const MOBILE_FRIENDLY_FALSE_APP_RE =
  /\bmobile[- ]?(?:friendly|responsive|first|ready|optimized|optimization|view|version|layout|browser|browsers|web|design)\b|\bresponsive\s+(?:on|for)\s+mobile\b/i;

const ORDER_IDIOM_RE = /\b(?:in\s+order\s+(?:to|for|that)|out\s+of\s+order)\b/i;
const PROJECT_GENERIC_RE =
  /\b(?:this|the|our|your|a|new)\s+project\b|\bproject\s+(?:requirements?|scope|timeline|budget|brief|request|goals?|launch|deadline)\b/i;

export const DOMAIN_RULES: DomainRule[] = [
  // ---------------- 1. E-COMMERCE ----------------
  {
    domain: 'ecommerce',
    category: 'Deliverable',
    title: 'Online store',
    pattern:
      /\b(?:e-?commerce\s+(?:store|shop|platform|site)|online\s+(?:store|shop|storefront|marketplace)|web\s*store|storefront)\b/gi,
    skipIfOverlapsFactTitles: ['Website', 'Web app'],
  },
  {
    domain: 'ecommerce',
    category: 'Pages',
    title: 'Homepage',
    alsoForDomains: ['business_website', 'portfolio', 'saas'],
    pattern: /\bhomepage\b/gi,
    skipIfOverlapsFactTitles: ['Named page'],
  },
  {
    domain: 'ecommerce',
    category: 'Pages',
    title: 'Product pages',
    pattern: /\bproduct\s+(?:detail\s+)?pages?\b|\bproduct\s+listings?\b/gi,
    skipIfOverlapsFactTitles: ['Named page'],
  },
  {
    domain: 'ecommerce',
    category: 'Feature',
    title: 'Product catalog',
    pattern: /\bproduct\s+catalo(?:g|gue)s?\b|\bshowcas(?:e|ing)\s+(?:latest\s+|featured\s+)?products?\b/gi,
  },
  {
    domain: 'ecommerce',
    category: 'Feature',
    title: 'Product details',
    pattern: /\bproduct\s+(?:details?|descriptions?|variants?|specifications?)\b/gi,
  },
  {
    domain: 'ecommerce',
    category: 'Feature',
    title: 'Product details',
    requiresDomainMatch: true,
    pattern:
      /\b(?:product\s+)?images?,\s*descriptions?,?\s*(?:and\s+)?pric(?:e|es|ing)\b|\bdescriptions?\s+and\s+pric(?:e|es|ing)\b/gi,
  },
  {
    domain: 'ecommerce',
    category: 'Feature',
    title: 'Shopping cart',
    pattern: /\b(?:shopping\s+cart|add\s+to\s+cart|cart\s+(?:functionality|system|feature))\b/gi,
  },
  {
    domain: 'ecommerce',
    category: 'Feature',
    title: 'Shopping cart',
    requiresDomainMatch: true,
    pattern: /\bcart\b/gi,
  },
  {
    domain: 'ecommerce',
    category: 'Feature',
    title: 'Checkout',
    pattern: /\bcheckout(?:\s+(?:flow|process|functionality|page|system))?\b/gi,
  },
  {
    domain: 'ecommerce',
    category: 'Feature',
    title: 'Payment gateway',
    alsoForDomains: ['saas', 'booking'],
    pattern: /\b(?:payment\s+gateways?|stripe|paypal|razorpay|apple\s+pay|google\s+pay)\b/gi,
    skipIfOverlapsFactTitles: ['Online payments'],
  },
  {
    domain: 'ecommerce',
    category: 'Feature',
    title: 'Order confirmation emails',
    pattern: /\border\s+confirmation\s+e-?mails?\b/gi,
  },
  {
    domain: 'ecommerce',
    category: 'Feature',
    title: 'Order management',
    alsoForDomains: ['admin_dashboard'],
    pattern:
      /\b(?:order\s+management|manage\s+orders?|track\s+orders?|order\s+tracking|order\s+history|order\s+fulfillment|process\s+orders?)\b/gi,
  },
  {
    domain: 'ecommerce',
    category: 'Feature',
    title: 'Order management',
    requiresDomainMatch: true,
    pattern: /\borders?\b/gi,
    excludeMatch: (clauseText, localStart, localEnd) => {
      const window = clauseText.slice(Math.max(0, localStart - 12), Math.min(clauseText.length, localEnd + 18));
      return ORDER_IDIOM_RE.test(window) || /\border\s+confirmation\b/i.test(window);
    },
  },
  {
    domain: 'ecommerce',
    category: 'Feature',
    title: 'Inventory management',
    requiresDomainMatch: true,
    alsoForDomains: ['crm_erp'],
    pattern: /\b(?:inventory(?:\s+(?:management|tracking|control|sync))?|stock\s+(?:management|tracking|levels?))\b/gi,
  },
  {
    domain: 'ecommerce',
    category: 'Feature',
    title: 'Shipping',
    requiresDomainMatch: true,
    pattern: /\bshipping(?:\s+(?:rates?|methods?|options?|tracking|calculation|zones?|integration))?\b/gi,
  },
  {
    domain: 'ecommerce',
    category: 'Feature',
    title: 'Customer registration',
    alsoForDomains: ['saas', 'booking'],
    pattern: /\b(?:customer|user|member)\s+registration\b|\baccount\s+creation\b/gi,
    skipIfOverlapsFactTitles: ['Login'],
  },

  // ---------------- 2. BUSINESS / CORPORATE WEBSITE ----------------
  {
    domain: 'business_website',
    category: 'Feature',
    title: 'Company information',
    requiresDomainMatch: true,
    pattern: /\bcompany\s+(?:information|info|overview|profile|background|history)\b/gi,
  },
  {
    domain: 'business_website',
    category: 'Pages',
    title: 'About section',
    requiresDomainMatch: true,
    pattern: /\babout\s+us\b(?!\s+page)/gi,
    skipIfOverlapsFactTitles: ['Named page'],
  },
  {
    domain: 'business_website',
    category: 'Feature',
    title: 'Services overview',
    requiresDomainMatch: true,
    pattern: /\b(?:our\s+)?services?\s+(?:overview|section|offerings?|list(?:ing)?)\b|\bservice\s+offerings?\b/gi,
    skipIfOverlapsFactTitles: ['Named page'],
  },
  {
    domain: 'business_website',
    category: 'Feature',
    title: 'Testimonials',
    requiresDomainMatch: true,
    alsoForDomains: ['portfolio'],
    pattern: /\b(?:(?:client|customer)\s+)?testimonials?\b/gi,
  },
  {
    domain: 'business_website',
    category: 'Feature',
    title: 'CMS',
    pattern: /\b(?:headless\s+)?cms\b|\bcontent\s+management\s+system\b|\bwordpress\b|\bwebflow\b/gi,
  },
  {
    domain: 'business_website',
    category: 'Feature',
    title: 'FAQ section',
    requiresDomainMatch: true,
    pattern: /\bfaq(?:s)?(?:\s+(?:page|section))?\b/gi,
  },
  {
    // Responsive / mobile-friendly web design is a web UI feature, never a native mobile_app
    category: 'Feature',
    title: 'Responsive design',
    pattern:
      /\b(?:mobile[- ]friendly(?:\s+design)?|mobile[- ]responsive(?:\s+design)?|responsive\s+(?:web\s+)?design|responsive\s+layout)\b/gi,
  },

  // ---------------- 3. SAAS APPLICATION ----------------
  {
    domain: 'saas',
    category: 'Deliverable',
    title: 'SaaS application',
    pattern: /\bsaas\s+(?:app(?:lication)?|platform|product|system|tool)\b|\bsoftware[- ]as[- ]a[- ]service\b/gi,
    skipIfOverlapsFactTitles: ['Web app', 'Website'],
  },
  {
    domain: 'saas',
    category: 'Feature',
    title: 'Subscription plans',
    pattern: /\bsubscription\s+(?:plans?|tiers?|model|management)\b|\bpricing\s+tiers?\b|\bfree\s+trial\b/gi,
  },
  {
    domain: 'saas',
    category: 'Feature',
    title: 'Billing',
    pattern:
      /\b(?:recurring|subscription|usage[- ]based|seat[- ]based|stripe)\s+billing\b|\bbilling\s+(?:portal|system|management)\b/gi,
  },
  {
    domain: 'saas',
    category: 'Feature',
    title: 'Billing',
    requiresDomainMatch: true,
    pattern: /\bbilling\b/gi,
  },
  {
    domain: 'saas',
    category: 'Feature',
    title: 'Multi-tenancy',
    pattern: /\bmulti[- ]?tenan(?:t|cy)\b|\btenant\s+(?:isolation|management)\b/gi,
  },
  {
    domain: 'saas',
    category: 'Feature',
    title: 'User onboarding',
    requiresDomainMatch: true,
    pattern: /\b(?:(?:self[- ]serve|user|customer|team)\s+)?onboarding(?:\s+(?:flow|wizard|process))?\b/gi,
  },
  {
    domain: 'saas',
    category: 'Feature',
    title: 'Authentication',
    alsoForDomains: ['api_backend'],
    pattern:
      /\b(?:jwt\s+auth(?:entication)?|oauth\s*2?(?:\.0)?|token[- ]based\s+auth(?:entication)?|single\s+sign[- ]on|\bsso\b|two[- ]factor\s+auth(?:entication)?|\b2fa\b|\bmfa\b|authentication)\b/gi,
    skipIfOverlapsFactTitles: ['Login'],
  },
  {
    domain: 'saas',
    category: 'Feature',
    title: 'User workspace',
    pattern: /\b(?:user|team|organization|org|shared)\s+workspaces?\b/gi,
  },
  {
    domain: 'saas',
    category: 'Feature',
    title: 'User workspace',
    requiresDomainMatch: true,
    pattern: /\bworkspaces?\b/gi,
  },

  // ---------------- 4. ADMIN DASHBOARD ----------------
  {
    domain: 'admin_dashboard',
    category: 'Deliverable',
    title: 'Admin dashboard',
    pattern:
      /\b(?:admin\s+(?:dashboard|panel|portal|console|interface)|back[- ]?office|management\s+(?:dashboard|panel|console)|control\s+panel)\b/gi,
  },
  {
    domain: 'admin_dashboard',
    category: 'Feature',
    title: 'Analytics',
    requiresDomainMatch: true,
    alsoForDomains: ['saas'],
    pattern: /\banalytics(?:\s+(?:dashboard|panel|tracking|overview))?\b/gi,
  },
  {
    domain: 'admin_dashboard',
    category: 'Feature',
    title: 'Charts & visualizations',
    requiresDomainMatch: true,
    pattern: /\b(?:charts?|graphs?|data\s+visualizations?|kpis?)\b/gi,
  },
  {
    domain: 'admin_dashboard',
    category: 'Feature',
    title: 'User management',
    pattern: /\b(?:user\s+management|manage\s+(?:users|accounts|members))\b/gi,
  },
  {
    domain: 'admin_dashboard',
    category: 'Feature',
    title: 'Permissions',
    requiresDomainMatch: true,
    alsoForDomains: ['saas', 'crm_erp'],
    pattern:
      /\b(?:role[- ]based\s+(?:access(?:\s+control)?|permissions?)|\brbac\b|access\s+control|permissions?(?:\s+management)?)\b/gi,
  },
  {
    domain: 'admin_dashboard',
    category: 'Feature',
    title: 'Reports',
    requiresDomainMatch: true,
    alsoForDomains: ['crm_erp', 'saas'],
    pattern:
      /\b(?:export(?:able)?\s+reports?|custom\s+reports?|financial\s+reports?|sales\s+reports?|reporting(?:\s+module|\s+tools?)?|reports?)\b/gi,
  },
  {
    domain: 'admin_dashboard',
    category: 'Feature',
    title: 'Product management',
    requiresDomainMatch: true,
    alsoForDomains: ['ecommerce'],
    pattern: /\b(?:add(?:\s+and\s+edit|\s*\/\s*edit)?\s+products?|product\s+management|manage\s+products?)\b/gi,
  },
  {
    domain: 'admin_dashboard',
    category: 'Feature',
    title: 'Audit logs',
    requiresDomainMatch: true,
    alsoForDomains: ['saas', 'crm_erp'],
    pattern: /\baudit\s+logs?\b|\bactivity\s+logs?\b/gi,
  },

  // ---------------- 5. MOBILE APPLICATION ----------------
  {
    domain: 'mobile_app',
    category: 'Deliverable',
    title: 'Mobile app',
    pattern:
      /\b(?:mobile\s+app(?:lications?|s)?|native\s+(?:mobile\s+)?app(?:lications?|s)?|cross[- ]platform\s+(?:mobile\s+)?app(?:lications?|s)?|(?:ios|android)\s+app(?:lications?|s)?)\b/gi,
    excludeMatch: (clauseText, localStart, localEnd) => {
      const window = clauseText.slice(Math.max(0, localStart - 20), Math.min(clauseText.length, localEnd + 20));
      return MOBILE_FRIENDLY_FALSE_APP_RE.test(window);
    },
  },
  {
    domain: 'mobile_app',
    category: 'Feature',
    title: 'Android support',
    requiresDomainMatch: true,
    pattern: /\bandroid\b/gi,
    excludeMatch: (clauseText, _localStart, localEnd) =>
      /^\s+(?:browsers?|devices?|users?|visitors?|news|articles?|guides?|tutorials?)\b/i.test(
        clauseText.slice(localEnd, Math.min(clauseText.length, localEnd + 20))
      ),
  },
  {
    domain: 'mobile_app',
    category: 'Feature',
    title: 'iOS support',
    requiresDomainMatch: true,
    pattern: /\bios\b/gi,
    excludeMatch: (clauseText, _localStart, localEnd) =>
      /^\s+(?:browsers?|devices?|users?|visitors?|news|articles?|guides?|tutorials?)\b/i.test(
        clauseText.slice(localEnd, Math.min(clauseText.length, localEnd + 20))
      ),
  },
  {
    domain: 'mobile_app',
    category: 'Feature',
    title: 'Push notifications',
    pattern: /\bpush\s+notifications?\b/gi,
  },
  {
    domain: 'mobile_app',
    category: 'Feature',
    title: 'Device features',
    requiresDomainMatch: true,
    pattern:
      /\b(?:device\s+features?|camera\s+(?:access|integration)|gps(?:\s+tracking)?|geolocation|biometric\s+(?:login|auth(?:entication)?)|face\s+id|touch\s+id|qr\s+(?:code\s+)?scanner|offline\s+(?:mode|sync))\b/gi,
  },

  // ---------------- 6. BOOKING / APPOINTMENT SYSTEM ----------------
  {
    domain: 'booking',
    category: 'Deliverable',
    title: 'Booking system',
    pattern: /\b(?:booking|appointment|reservation)\s+(?:system|platform|portal|engine|software)\b/gi,
    skipIfOverlapsFactTitles: ['Booking'],
  },
  {
    domain: 'booking',
    category: 'Feature',
    title: 'Availability',
    requiresDomainMatch: true,
    pattern:
      /\b(?:availability\s+(?:calendar|management|tracking)|real[- ]time\s+availability|staff\s+availability|time\s+slots?|availability)\b/gi,
  },
  {
    domain: 'booking',
    category: 'Feature',
    title: 'Calendar',
    requiresDomainMatch: true,
    pattern: /\b(?:calendar\s+(?:sync|integration|view)|google\s+calendar|outlook\s+calendar|calendar)\b/gi,
  },
  {
    domain: 'booking',
    category: 'Feature',
    title: 'Reservations',
    pattern: /\breservations?\b/gi,
  },
  {
    domain: 'booking',
    category: 'Feature',
    title: 'Scheduling',
    requiresDomainMatch: true,
    pattern: /\b(?:appointment\s+scheduling|online\s+scheduling|schedule\s+appointments?|reschedul(?:e|ing)|scheduling)\b/gi,
  },
  {
    domain: 'booking',
    category: 'Feature',
    title: 'Cancellations',
    requiresDomainMatch: true,
    pattern: /\bcancel(?:lation)?s?(?:\s+policy)?\b/gi,
  },
  {
    domain: 'booking',
    category: 'Feature',
    title: 'Reminders',
    requiresDomainMatch: true,
    pattern: /\b(?:(?:appointment|booking|sms|email)\s+reminders?|reminders?)\b/gi,
  },

  // ---------------- 7. CRM / ERP ----------------
  {
    domain: 'crm_erp',
    category: 'Deliverable',
    title: 'CRM / ERP system',
    pattern:
      /\b(?:crm|erp)(?:\s+(?:system|platform|software|portal|tool))?\b|\bcustomer\s+relationship\s+management\b|\benterprise\s+resource\s+planning\b/gi,
  },
  {
    domain: 'crm_erp',
    category: 'Feature',
    title: 'Lead management',
    pattern: /\blead\s+(?:management|tracking|capture)\b/gi,
  },
  {
    domain: 'crm_erp',
    category: 'Feature',
    title: 'Lead management',
    requiresDomainMatch: true,
    pattern: /\bleads?\b/gi,
  },
  {
    domain: 'crm_erp',
    category: 'Feature',
    title: 'Sales pipeline',
    pattern: /\b(?:sales\s+pipeline|deal\s+pipeline|opportunity\s+(?:tracking|stages?))\b/gi,
  },
  {
    domain: 'crm_erp',
    category: 'Feature',
    title: 'Customer management',
    requiresDomainMatch: true,
    pattern: /\b(?:customer\s+(?:records?|profiles?|database|management|interactions?)|client\s+records?|customers?)\b/gi,
  },
  {
    domain: 'crm_erp',
    category: 'Feature',
    title: 'Employee management',
    requiresDomainMatch: true,
    pattern:
      /\b(?:employee\s+(?:management|directory|records?)|hr\s+(?:module|management)|payroll|leave\s+management|employees?)\b/gi,
  },
  {
    domain: 'crm_erp',
    category: 'Feature',
    title: 'Finance & invoicing',
    requiresDomainMatch: true,
    pattern:
      /\b(?:finance\s+(?:module|management|tracking)|accounting(?:\s+module|\s+integration)?|invoicing|purchase\s+orders?|finance)\b/gi,
  },
  {
    domain: 'crm_erp',
    category: 'Feature',
    title: 'Operations management',
    requiresDomainMatch: true,
    pattern:
      /\b(?:operations?\s+(?:management|tracking|workflow)|warehouse\s+management|vendor\s+management|operations?)\b/gi,
  },

  // ---------------- 8. PORTFOLIO WEBSITE ----------------
  {
    domain: 'portfolio',
    category: 'Deliverable',
    title: 'Portfolio website',
    pattern:
      /\b(?:portfolio\s+(?:web ?site|site)|(?:personal|creative|design(?:er)?|developer|photographer|photography)\s+portfolio)\b/gi,
    skipIfOverlapsFactTitles: ['Website'],
  },
  {
    domain: 'portfolio',
    category: 'Feature',
    title: 'Project showcase',
    pattern: /\b(?:project\s+showcase|featured\s+(?:projects?|work)|past\s+(?:projects?|work)|selected\s+(?:projects?|work))\b/gi,
  },
  {
    domain: 'portfolio',
    category: 'Feature',
    title: 'Project showcase',
    requiresDomainMatch: true,
    pattern: /\bprojects?\b/gi,
    excludeMatch: (clauseText, localStart, localEnd) => {
      const window = clauseText.slice(Math.max(0, localStart - 12), Math.min(clauseText.length, localEnd + 20));
      return PROJECT_GENERIC_RE.test(window);
    },
  },
  {
    domain: 'portfolio',
    category: 'Feature',
    title: 'Case studies',
    alsoForDomains: ['business_website'],
    pattern: /\bcase\s+studies?\b/gi,
  },
  {
    domain: 'portfolio',
    category: 'Feature',
    title: 'Skills section',
    requiresDomainMatch: true,
    pattern: /\bskills?(?:\s+(?:section|list|matrix|showcase))?\b/gi,
  },
  {
    domain: 'portfolio',
    category: 'Feature',
    title: 'Resume / CV',
    requiresDomainMatch: true,
    pattern: /\b(?:resume|curriculum\s+vitae|\bcv\b)\b/gi,
  },

  // ---------------- 9. API / BACKEND SYSTEM ----------------
  {
    domain: 'api_backend',
    category: 'Deliverable',
    title: 'API / Backend system',
    pattern:
      /\b(?:rest(?:ful)?\s+apis?|graphql\s+apis?|backend\s+(?:system|service|architecture|api|server)|api\s+(?:server|gateway|service)|microservices?)\b/gi,
  },
  {
    domain: 'api_backend',
    category: 'Feature',
    title: 'API endpoints',
    pattern: /\b(?:api\s+)?endpoints?\b/gi,
  },
  {
    domain: 'api_backend',
    category: 'Feature',
    title: 'Database',
    requiresDomainMatch: true,
    alsoForDomains: ['saas', 'crm_erp'],
    pattern: /\b(?:postgresql|postgres|mysql|mongodb|dynamodb|database(?:\s+(?:schema|design|layer))?)\b/gi,
  },
  {
    domain: 'api_backend',
    category: 'Feature',
    title: 'Webhooks',
    pattern: /\bwebhooks?\b/gi,
  },
  {
    domain: 'api_backend',
    category: 'Feature',
    title: 'Integrations',
    requiresDomainMatch: true,
    alsoForDomains: ['saas', 'ecommerce', 'crm_erp'],
    pattern: /\b(?:third[- ]party\s+(?:api\s+)?integrations?|external\s+apis?|api\s+integrations?|integrations?)\b/gi,
  },

  // ---------------- 10. AI-POWERED APPLICATION ----------------
  {
    domain: 'ai_app',
    category: 'Deliverable',
    title: 'AI application',
    pattern:
      /\b(?:ai[- ]powered\s+(?:app(?:lication)?|platform|system|tool|website)|generative\s+ai\s+(?:app(?:lication)?|platform|system))\b/gi,
    skipIfOverlapsFactTitles: ['Web app', 'Website'],
  },
  {
    domain: 'ai_app',
    category: 'Feature',
    title: 'LLM integration',
    pattern:
      /\b(?:llms?|large\s+language\s+models?|openai|anthropic|claude|gemini|gpt[- ]?[345]|langchain)\b/gi,
  },
  {
    domain: 'ai_app',
    category: 'Feature',
    title: 'AI chatbot',
    pattern: /\b(?:ai\s+chatbot|llm\s+chatbot|ai\s+assistant|ai\s+copilot)\b/gi,
    excludeMatch: (clauseText, localStart) =>
      /\b(?:rule[- ]based|without\s+ai|non[- ]ai|ordinary)\s*$/i.test(clauseText.slice(0, localStart)),
  },
  {
    domain: 'ai_app',
    category: 'Feature',
    title: 'AI-generated content',
    pattern:
      /\b(?:ai[- ]generated\s+(?:content|text|summaries?|copy|images?)|ai\s+content\s+generation)\b/gi,
  },
  {
    domain: 'ai_app',
    category: 'Feature',
    title: 'Document understanding',
    pattern:
      /\b(?:document\s+(?:understanding|intelligence|extraction)|ai\s+document\s+(?:analysis|processing|parsing))\b/gi,
  },
  {
    domain: 'ai_app',
    category: 'Feature',
    title: 'Semantic search',
    pattern: /\b(?:semantic\s+search|vector\s+search|rag\s+search)\b/gi,
    subsumesFactTitles: ['Search'],
  },
  {
    domain: 'ai_app',
    category: 'Feature',
    title: 'AI recommendations',
    pattern:
      /\b(?:ai[- ]powered\s+recommendations?|ai\s+recommendations?|intelligent\s+recommendations?)\b/gi,
  },
];
