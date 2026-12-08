import { hasActiveNegatorBefore, hasTrailingNegation } from './modalityContext';
import { NEGATOR_AFTER } from './rules';
import {
  getUrlAndEmailSpans,
  isInsideAnySpan,
  parseSentencesAndClauses,
  type ClauseSpan,
  type SentenceSpan,
} from './textParser';
import type { Evidence } from './types';

export type ProjectDomain =
  | 'ecommerce'
  | 'business_website'
  | 'saas'
  | 'admin_dashboard'
  | 'mobile_app'
  | 'booking'
  | 'crm_erp'
  | 'portfolio'
  | 'api_backend'
  | 'ai_app';

export interface DomainSignal {
  ruleId: string;
  weight: number;
  evidence: Evidence;
}

export interface DomainMatch {
  domain: ProjectDomain;
  label: string;
  score: number;
  confidence: 'high' | 'medium';
  signals: DomainSignal[];
}

export interface DomainDetectionResult {
  domains: DomainMatch[];
  detectedDomainSet: Set<ProjectDomain>;
  primaryDomain?: ProjectDomain;
}

interface DomainSignalRule {
  id: string;
  weight: number;
  pattern: RegExp;
  excludeMatch?: (clauseText: string, localStart: number, localEnd: number) => boolean;
}

interface DomainSpec {
  domain: ProjectDomain;
  label: string;
  threshold: number;
  signals: DomainSignalRule[];
}

export const DOMAIN_LABELS: Record<ProjectDomain, string> = {
  ecommerce: 'E-commerce',
  business_website: 'Business / Corporate Website',
  saas: 'SaaS Application',
  admin_dashboard: 'Admin Dashboard',
  mobile_app: 'Mobile Application',
  booking: 'Booking / Appointment System',
  crm_erp: 'CRM / ERP',
  portfolio: 'Portfolio Website',
  api_backend: 'API / Backend System',
  ai_app: 'AI-powered Application',
};

const MOBILE_WEBSITE_FALSE_POSITIVE_RE =
  /\bmobile[- ]?(?:friendly|responsive|first|ready|optimized|optimization|view|version|layout|browser|browsers|web|design)\b|\bresponsive\s+(?:on|for)\s+mobile\b/i;

const NON_AI_AUTOMATION_GUARD_RE =
  /\b(?:rule[- ]based|without\s+ai|non[- ]ai|ordinary|simple|button[- ]based|scripted)\s*$/i;

const DOMAIN_SPECS: DomainSpec[] = [
  {
    domain: 'ecommerce',
    label: DOMAIN_LABELS.ecommerce,
    threshold: 3,
    signals: [
      {
        id: 'ecom_anchor',
        weight: 3.5,
        pattern: /\be-?commerce\b|\bonline\s+(?:store|shop|storefront|marketplace)\b|\bweb\s*store\b|\bstorefront\b/gi,
      },
      {
        id: 'ecom_platforms',
        weight: 3.5,
        pattern: /\b(?:shopify|woocommerce|magento|bigcommerce|prestashop|opencart)\b/gi,
      },
      {
        id: 'ecom_cart_anchor',
        weight: 3,
        pattern: /\bshopping\s+cart\b|\bcart\s+(?:and|&)\s+checkout\b|\badd\s+to\s+cart\b/gi,
      },
      {
        id: 'ecom_catalog_anchor',
        weight: 3,
        pattern: /\bproduct\s+catalo(?:g|gue)s?\b/gi,
      },
      {
        id: 'ecom_product_pages',
        weight: 2,
        pattern:
          /\bproduct\s+(?:detail\s+)?pages?\b|\bproduct\s+listings?\b|\bshowcas(?:e|ing)\s+(?:latest\s+|featured\s+)?products?\b/gi,
      },
      {
        id: 'ecom_checkout',
        weight: 2,
        pattern: /\bcheckout(?:\s+(?:flow|process|page|functionality|system))?\b/gi,
      },
      {
        id: 'ecom_orders',
        weight: 1.5,
        pattern:
          /\b(?:manage|track|customer|place|processing)\s+orders?\b|\border\s+(?:management|tracking|history|confirmation(?:\s+e-?mails?)?|fulfillment|status)\b/gi,
      },
      {
        id: 'ecom_inventory',
        weight: 1.5,
        pattern: /\b(?:inventory|stock)\s+(?:management|tracking|levels?|updates?|control)\b|\bskus?\b/gi,
      },
      {
        id: 'ecom_shipping',
        weight: 1.5,
        pattern: /\bshipping\s+(?:rates?|methods?|options?|tracking|calculation|zones?)\b/gi,
      },
      {
        id: 'ecom_merchandising',
        weight: 1,
        pattern: /\b(?:wishlist|promo\s+codes?|discount\s+codes?|coupons?|product\s+variants?)\b/gi,
      },
    ],
  },
  {
    domain: 'business_website',
    label: DOMAIN_LABELS.business_website,
    threshold: 3,
    signals: [
      {
        id: 'biz_anchor',
        weight: 3.5,
        pattern:
          /\b(?:corporate|business|company|marketing|brochure|agency|consulting|b2b)\s+(?:web ?site|site)\b|\bweb ?site\s+for\s+(?:our|my|the)\s+(?:company|business|agency|firm)\b/gi,
      },
      {
        id: 'biz_company_info',
        weight: 1.5,
        pattern:
          /\bcompany\s+(?:information|info|overview|profile|background|history)\b|\babout\s+(?:us|the\s+company)\b/gi,
      },
      {
        id: 'biz_services',
        weight: 1.5,
        pattern: /\b(?:our\s+)?services?\s+(?:page|section|overview|offerings?|list(?:ing)?)\b|\bservice\s+offerings?\b/gi,
      },
      {
        id: 'biz_testimonials',
        weight: 1.5,
        pattern: /\b(?:client|customer)\s+testimonials?\b/gi,
      },
      {
        id: 'biz_entity',
        weight: 1.5,
        pattern:
          /\b(?:law\s+firm|accounting\s+firm|consulting\s+(?:firm|company|agency)|marketing\s+agency|real\s+estate\s+agency|b2b\s+company|our\s+company)\b/gi,
      },
      {
        id: 'biz_cms',
        weight: 1.5,
        pattern: /\b(?:headless\s+)?cms\b|\bcontent\s+management\s+system\b|\bwordpress\b|\bwebflow\b/gi,
      },
      {
        id: 'biz_lead_inquiry',
        weight: 1,
        pattern: /\b(?:contact\s+form|request\s+(?:a\s+)?quote|inquiry\s+form|lead\s+capture)\b/gi,
      },
      {
        id: 'biz_team_faq',
        weight: 1,
        pattern: /\b(?:team\s+(?:page|section|members?)|leadership\s+team|faq\s+(?:page|section))\b/gi,
      },
    ],
  },
  {
    domain: 'saas',
    label: DOMAIN_LABELS.saas,
    threshold: 3,
    signals: [
      {
        id: 'saas_anchor',
        weight: 3.5,
        pattern: /\bsaas\b|\bsoftware[- ]as[- ]a[- ]service\b/gi,
      },
      {
        id: 'saas_multitenant',
        weight: 3.5,
        pattern: /\bmulti[- ]?tenan(?:t|cy)\b|\btenant\s+(?:isolation|management)\b/gi,
      },
      {
        id: 'saas_subscriptions',
        weight: 3,
        pattern:
          /\bsubscription\s+(?:plans?|tiers?|billing|management|model|platform)\b|\brecurring\s+billing\b/gi,
      },
      {
        id: 'saas_workspaces',
        weight: 2,
        pattern: /\b(?:user|team|organization|org)\s+workspaces?\b|\bworkspace\s+switching\b/gi,
      },
      {
        id: 'saas_onboarding',
        weight: 1.5,
        pattern: /\b(?:self[- ]serve\s+|user\s+|customer\s+|team\s+)?onboarding(?:\s+(?:flow|wizard|process))?\b/gi,
      },
      {
        id: 'saas_trials_seats',
        weight: 1.5,
        pattern:
          /\b(?:free\s+trial|trial\s+period|pricing\s+tiers?|plan\s+upgrades?|downgrades?|seat[- ]based|per[- ]seat|invite\s+team\s+members?)\b/gi,
      },
      {
        id: 'saas_billing_portal',
        weight: 1.5,
        pattern: /\b(?:stripe\s+(?:billing|subscriptions?)|billing\s+portal|usage[- ]based\s+billing)\b/gi,
      },
      {
        id: 'saas_sso_rbac',
        weight: 1.5,
        pattern: /\b(?:role[- ]based\s+access|\brbac\b|\bsso\b|single\s+sign[- ]on)\b/gi,
      },
    ],
  },
  {
    domain: 'admin_dashboard',
    label: DOMAIN_LABELS.admin_dashboard,
    threshold: 3,
    signals: [
      {
        id: 'admin_anchor',
        weight: 3.5,
        pattern:
          /\badmin\s+(?:dashboard|panel|portal|console|interface)\b|\bback[- ]?office\b|\bmanagement\s+(?:dashboard|panel|console)\b|\b(?:internal|analytics|reporting)\s+dashboard\b|\bcontrol\s+panel\b/gi,
      },
      {
        id: 'admin_user_mgmt',
        weight: 1.5,
        pattern: /\buser\s+management\b|\bmanage\s+(?:users|accounts|members|staff)\b/gi,
      },
      {
        id: 'admin_permissions',
        weight: 1.5,
        pattern: /\b(?:role[- ]based\s+)?permissions?\b|\baccess\s+control\b|\buser\s+roles?\b/gi,
      },
      {
        id: 'admin_analytics_charts',
        weight: 1.5,
        pattern:
          /\b(?:analytics|metrics|kpis?)\b[^.!?\n]{0,30}\b(?:charts?|graphs?|reports?)\b|\b(?:charts?|graphs?)\s+(?:and|&)\s+(?:reports?|analytics)\b/gi,
      },
      {
        id: 'admin_moderation_audit',
        weight: 1.5,
        pattern: /\baudit\s+logs?\b|\bmoderation\s+(?:queue|panel|tools?)\b|\bcontent\s+moderation\b/gi,
      },
      {
        id: 'admin_ops',
        weight: 1.5,
        pattern: /\bmanage\s+(?:products|orders|listings|bookings|content)\b|\badd\s+products\b/gi,
      },
      {
        id: 'admin_export',
        weight: 1,
        pattern: /\bexport\s+(?:csv|pdf|excel|reports?)\b|\bdownload(?:able)?\s+reports?\b/gi,
      },
    ],
  },
  {
    domain: 'mobile_app',
    label: DOMAIN_LABELS.mobile_app,
    threshold: 3,
    signals: [
      {
        id: 'mobile_app_anchor',
        weight: 3.5,
        pattern:
          /\b(?:mobile|native(?:\s+mobile)?|cross[- ]platform(?:\s+mobile)?)\s+app(?:lications?|s)?\b|\b(?:ios\s+(?:and|&|\/)\s+android|android\s+(?:and|&|\/)\s+ios)\s+app(?:lications?|s)?\b|\b(?:ios|android)\s+app(?:lications?|s)?\b/gi,
        excludeMatch: (clauseText, localStart, localEnd) => {
          const window = clauseText.slice(Math.max(0, localStart - 20), Math.min(clauseText.length, localEnd + 20));
          return MOBILE_WEBSITE_FALSE_POSITIVE_RE.test(window);
        },
      },
      {
        id: 'mobile_os_pair',
        weight: 2,
        pattern: /\b(?:ios\s+(?:and|&|\/)\s+android|android\s+(?:and|&|\/)\s+ios)\b/gi,
        excludeMatch: (clauseText, localStart, localEnd) => {
          const after = clauseText.slice(localEnd, Math.min(clauseText.length, localEnd + 24));
          const window = clauseText.slice(Math.max(0, localStart - 20), Math.min(clauseText.length, localEnd + 24));
          return (
            MOBILE_WEBSITE_FALSE_POSITIVE_RE.test(window) ||
            /^\s+(?:browsers?|devices?|users?|visitors?|news|articles?|guides?|tutorials?|screens?)\b/i.test(after)
          );
        },
      },
      {
        id: 'mobile_frameworks_stores',
        weight: 3.5,
        pattern:
          /\b(?:react\s+native|flutter|swiftui|jetpack\s+compose|apple\s+app\s+store|google\s+play(?:\s+store)?|play\s+store|app\s+store)\b/gi,
      },
      {
        id: 'mobile_push',
        weight: 1.5,
        pattern: /\bpush\s+notifications?\b/gi,
      },
      {
        id: 'mobile_device',
        weight: 1.5,
        pattern:
          /\b(?:biometric\s+(?:login|auth(?:entication)?)|face\s+id|touch\s+id|camera\s+(?:access|integration)|qr\s+(?:code\s+)?scanner|gps\s+tracking|offline\s+(?:mode|sync)|deep\s+link(?:ing|s)?)\b/gi,
      },
      {
        id: 'mobile_platforms',
        weight: 1.5,
        pattern: /\b(?:ios|android)\s+(?:version|build|client|support)\b|\bmobile\s+screens?\b/gi,
      },
    ],
  },
  {
    domain: 'booking',
    label: DOMAIN_LABELS.booking,
    threshold: 3,
    signals: [
      {
        id: 'booking_anchor',
        weight: 3.5,
        pattern:
          /\b(?:booking|appointment|reservation)\s+(?:system|platform|portal|engine|software|app|website)\b|\b(?:online\s+(?:booking|scheduling|appointments?|reservations?)|appointment\s+(?:booking|scheduling)|slot\s+booking)\b/gi,
      },
      {
        id: 'booking_availability',
        weight: 1.5,
        pattern:
          /\b(?:availability\s+calendar|staff\s+availability|real[- ]time\s+availability|available\s+time\s*slots?|time\s+slots?)\b/gi,
      },
      {
        id: 'booking_calendar',
        weight: 1.5,
        pattern: /\b(?:calendar\s+(?:sync|integration|view)|google\s+calendar|outlook\s+calendar|ical)\b/gi,
      },
      {
        id: 'booking_cancel',
        weight: 1.5,
        pattern:
          /\b(?:reschedul(?:e|ing)|cancel(?:lation)?s?(?:\s+policy)?|modify\s+(?:bookings?|appointments?|reservations?))\b/gi,
      },
      {
        id: 'booking_reminders',
        weight: 1.5,
        pattern: /\b(?:appointment|booking|sms|email)\s+reminders?\b/gi,
      },
      {
        id: 'booking_nouns',
        weight: 1.5,
        pattern: /\b(?:appointments?|reservations?|bookings?)\b/gi,
      },
    ],
  },
  {
    domain: 'crm_erp',
    label: DOMAIN_LABELS.crm_erp,
    threshold: 3,
    signals: [
      {
        id: 'crm_erp_anchor',
        weight: 3.5,
        pattern:
          /\bcrm\b|\berp\b|\bcustomer\s+relationship\s+management\b|\benterprise\s+resource\s+planning\b/gi,
      },
      {
        id: 'crm_pipeline_anchor',
        weight: 3,
        pattern: /\bsales\s+pipeline\b|\blead\s+(?:management|tracking)\b|\bdeal\s+pipeline\b/gi,
      },
      {
        id: 'crm_leads_deals',
        weight: 2,
        pattern:
          /\b(?:leads?|prospects?)\b[^.!?\n]{0,25}\b(?:pipeline|stages?|follow[- ]ups?|conversion|tracking)\b|\bopportunity\s+(?:tracking|stages?)\b/gi,
      },
      {
        id: 'erp_hr_employees',
        weight: 1.5,
        pattern:
          /\b(?:employee\s+(?:management|directory|records?)|hr\s+(?:module|management)|payroll|leave\s+management|attendance\s+tracking)\b/gi,
      },
      {
        id: 'erp_finance_ops',
        weight: 1.5,
        pattern:
          /\b(?:finance\s+(?:module|management|tracking)|accounting\s+(?:module|integration)|purchase\s+orders?|vendor\s+management|supplier\s+management|operations\s+management)\b/gi,
      },
      {
        id: 'crm_customer_records',
        weight: 1.5,
        pattern: /\b(?:customer\s+(?:records?|profiles?|database|interactions?)|client\s+records?)\b/gi,
      },
      {
        id: 'erp_warehouse',
        weight: 1.5,
        pattern: /\b(?:warehouse\s+management|resource\s+planning)\b/gi,
      },
    ],
  },
  {
    domain: 'portfolio',
    label: DOMAIN_LABELS.portfolio,
    threshold: 3,
    signals: [
      {
        id: 'portfolio_anchor',
        weight: 3.5,
        pattern:
          /\bportfolio\s+(?:web ?site|site|page)\b|\b(?:personal|creative|design(?:er)?|developer|photographer|photography|architect(?:ure)?|freelance)\s+portfolio\b/gi,
      },
      {
        id: 'portfolio_case_studies',
        weight: 2,
        pattern: /\bcase\s+studies?\b/gi,
      },
      {
        id: 'portfolio_showcase',
        weight: 2,
        pattern:
          /\b(?:project\s+showcase|featured\s+(?:projects?|work)|past\s+(?:projects?|work)|selected\s+(?:projects?|work)|showcase\s+(?:my|our)\s+(?:projects?|work)|work\s+samples?)\b/gi,
      },
      {
        id: 'portfolio_resume',
        weight: 1.5,
        pattern: /\b(?:resume|curriculum\s+vitae|\bcv\b)\b/gi,
      },
      {
        id: 'portfolio_skills',
        weight: 1.5,
        pattern: /\bskills?\s+(?:section|list|matrix|showcase)\b|\b(?:skills?\s+and\s+experience|about\s+me)\b/gi,
      },
      {
        id: 'portfolio_gallery',
        weight: 1.5,
        pattern: /\b(?:photo|image|design|work)\s+gallery\b|\bgallery\s+of\s+(?:work|projects?|photos?)\b/gi,
      },
    ],
  },
  {
    domain: 'api_backend',
    label: DOMAIN_LABELS.api_backend,
    threshold: 3,
    signals: [
      {
        id: 'api_anchor',
        weight: 3.5,
        pattern:
          /\brest(?:ful)?\s+apis?\b|\bgraphql\s+apis?\b|\bapi\s+(?:server|gateway|service|layer|platform)\b|\bdeveloper\s+api\b|\bbackend\s+(?:system|service|api|architecture|server)\b|\bmicroservices?\b/gi,
      },
      {
        id: 'api_endpoints',
        weight: 2,
        pattern: /\b(?:api\s+)?endpoints?\b/gi,
      },
      {
        id: 'api_webhooks',
        weight: 2,
        pattern: /\bwebhooks?\b/gi,
      },
      {
        id: 'api_auth',
        weight: 1.5,
        pattern:
          /\b(?:api\s+keys?|jwt\s+auth(?:entication)?|oauth\s*2?(?:\.0)?|token[- ]based\s+auth(?:entication)?|bearer\s+tokens?)\b/gi,
      },
      {
        id: 'api_database',
        weight: 1.5,
        pattern:
          /\b(?:database\s+(?:schema|design|layer)|postgresql|postgres|mysql|mongodb|dynamodb|sql\s+database)\b/gi,
      },
      {
        id: 'api_docs_rate',
        weight: 1.5,
        pattern: /\b(?:third[- ]party\s+(?:api\s+)?integrations?|external\s+apis?|openapi|swagger|rate\s+limiting)\b/gi,
      },
    ],
  },
  {
    domain: 'ai_app',
    label: DOMAIN_LABELS.ai_app,
    threshold: 3,
    signals: [
      {
        id: 'ai_anchor',
        weight: 3.5,
        pattern:
          /\bai[- ]powered\b|\bgenerative\s+ai\b|\bgen\s*ai\b|\bllms?\b|\blarge\s+language\s+models?\b|\b(?:openai|anthropic|claude|gemini|gpt[- ]?[345]|langchain)\b/gi,
        excludeMatch: (clauseText, localStart) =>
          NON_AI_AUTOMATION_GUARD_RE.test(clauseText.slice(0, localStart)),
      },
      {
        id: 'ai_features_anchor',
        weight: 3.5,
        pattern:
          /\b(?:ai\s+(?:chatbot|assistant|agent|copilot|summarization|recommendations?|classification|extraction|search)|rag|retrieval[- ]augmented(?:\s+generation)?|semantic\s+search|vector\s+(?:database|search|embeddings?)|document\s+(?:understanding|intelligence|parsing\s+with\s+ai)|ai[- ]generated\s+(?:content|text|summaries?|copy|images?))\b/gi,
        excludeMatch: (clauseText, localStart) =>
          NON_AI_AUTOMATION_GUARD_RE.test(clauseText.slice(0, localStart)),
      },
      {
        id: 'ai_nlp_prompts',
        weight: 2,
        pattern:
          /\b(?:natural\s+language\s+(?:search|query|queries|processing)|prompt\s+(?:engineering|templates?)|knowledge\s+base\s+q&a)\b/gi,
      },
      {
        id: 'ai_intelligent_recs',
        weight: 1.5,
        pattern: /\b(?:intelligent\s+recommendations?|personalized\s+ai\s+recommendations?|ai\s+document\s+(?:analysis|processing))\b/gi,
      },
    ],
  },
];

function isClauseNegatedOrExcluded(
  clause: ClauseSpan,
  matchIndex: number,
  matchLength: number
): boolean {
  if (clause.sectionContext?.kind === 'excluded') return true;
  if (clause.inheritedNegationStart !== undefined) return true;

  const before = clause.text.slice(0, matchIndex);
  const after = clause.text.slice(matchIndex + matchLength);
  const immediateAfter = after.split(/\b(?:and|or|but|however|instead|rather)\b/i)[0] ?? '';

  if (hasActiveNegatorBefore(before)) return true;
  if (NEGATOR_AFTER.test(immediateAfter)) return true;
  if (hasTrailingNegation(before, after)) return true;

  return false;
}

export function detectDomains(
  input: string,
  preParsed?: Array<{ sentence: SentenceSpan; clauses: ClauseSpan[] }>
): DomainDetectionResult {
  if (typeof input !== 'string' || input.trim().length === 0) {
    return {
      domains: [],
      detectedDomainSet: new Set<ProjectDomain>(),
    };
  }

  const parsedSentences = preParsed ?? parseSentencesAndClauses(input);
  const protectedSpans = getUrlAndEmailSpans(input);
  const matches: DomainMatch[] = [];

  for (const spec of DOMAIN_SPECS) {
    const matchedRuleWeights = new Map<string, number>();
    const signals: DomainSignal[] = [];

    for (const { sentence, clauses } of parsedSentences) {
      if (sentence.isSectionHeader) continue;
      const sentenceTrimmed = sentence.text.trim();
      if (!sentenceTrimmed) continue;

      for (const clause of clauses) {
        if (clause.isTrailingQualifier) continue;
        if (clause.sectionContext?.kind === 'excluded') continue;

        for (const sigRule of spec.signals) {
          const flags = sigRule.pattern.flags.includes('g')
            ? sigRule.pattern.flags
            : `${sigRule.pattern.flags}g`;
          const re = new RegExp(sigRule.pattern.source, flags);

          for (const m of clause.text.matchAll(re)) {
            const localStart = m.index ?? 0;
            const localEnd = localStart + m[0].length;
            const start = clause.start + localStart;
            const end = clause.start + localEnd;
            if (end <= start) continue;
            if (isInsideAnySpan(protectedSpans, start, end)) {
              continue;
            }
            if (sigRule.excludeMatch?.(clause.text, localStart, localEnd)) {
              continue;
            }
            if (isClauseNegatedOrExcluded(clause, localStart, m[0].length)) {
              continue;
            }

            // Optional / Phase 2 section signals can be recorded with reduced weight so they don't classify alone
            const effectiveWeight =
              clause.sectionContext?.kind === 'unclear_section'
                ? sigRule.weight * 0.35
                : sigRule.weight;

            const prevBest = matchedRuleWeights.get(sigRule.id) ?? 0;
            if (effectiveWeight > prevBest) {
              matchedRuleWeights.set(sigRule.id, effectiveWeight);
            }

            signals.push({
              ruleId: sigRule.id,
              weight: effectiveWeight,
              evidence: {
                quote: input.slice(start, end),
                start,
                end,
                sentence: sentenceTrimmed,
              },
            });
          }
        }
      }
    }

    let score = 0;
    for (const w of matchedRuleWeights.values()) {
      score += w;
    }

    if (score >= spec.threshold && signals.length > 0) {
      matches.push({
        domain: spec.domain,
        label: spec.label,
        score: Math.round(score * 100) / 100,
        confidence: score >= 5 ? 'high' : 'medium',
        signals,
      });
    }
  }

  // Deterministic ordering: highest score first, preserving DOMAIN_SPECS order on ties
  const domainOrder = new Map<ProjectDomain, number>(
    DOMAIN_SPECS.map((s, idx) => [s.domain, idx])
  );
  matches.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return (domainOrder.get(a.domain) ?? 0) - (domainOrder.get(b.domain) ?? 0);
  });

  return {
    domains: matches,
    detectedDomainSet: new Set(matches.map((m) => m.domain)),
    primaryDomain: matches[0]?.domain,
  };
}
