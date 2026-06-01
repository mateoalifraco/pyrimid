import { NextRequest, NextResponse } from 'next/server';
import { getSeedProduct, paymentRequirement } from '@/lib/seed-products';
import { verifyPyrimidPaymentTx } from '@/lib/payment-verification';

function paymentRequired(req: NextRequest, product: NonNullable<ReturnType<typeof getSeedProduct>>) {
  const requirement = paymentRequirement(product, req.url);
  return NextResponse.json(
    {
      error: 'payment_required',
      message: `Pay ${product.price_display} USDC on Base through Pyrimid, then retry with X-PAYMENT or X-PAYMENT-TX.`,
      accepts: [requirement],
      docs: 'https://pyrimid.ai/quickstart',
      catalog: 'https://pyrimid.ai/api/v1/catalog?source=pyrimid-seed',
    },
    {
      status: 402,
      headers: {
        'X-PAYMENT-REQUIRED': JSON.stringify(requirement),
        'X-Pyrimid-Vendor': product.vendor_id,
        'X-Pyrimid-Product': product.product_id,
        'Cache-Control': 'no-store',
      },
    }
  );
}

type GitHubRepository = {
  full_name: string;
  html_url: string;
  description: string | null;
  stargazers_count: number;
  updated_at: string;
  topics?: string[];
  language: string | null;
};

const GITHUB_LEAD_QUERIES: Record<string, string> = {
  mcp: '"model context protocol" "server" in:readme stars:>10',
  x402: 'x402 USDC Base in:readme stars:>1',
  'agent-frameworks': '"AI agent" framework marketplace in:readme stars:>50',
  'api-tools': '"API" "pay per use" in:readme stars:>10',
};

function scoreLead(repo: GitHubRepository, segment: string) {
  const text = `${repo.full_name} ${repo.description || ''} ${(repo.topics || []).join(' ')}`.toLowerCase();
  let score = 35;

  if (text.includes('mcp') || text.includes('model context protocol')) score += 20;
  if (text.includes('x402') || text.includes('usdc') || text.includes('base')) score += 20;
  if (text.includes('api') || text.includes('server') || text.includes('tool')) score += 10;
  if (segment && text.includes(segment.toLowerCase())) score += 10;
  if (repo.stargazers_count > 1000) score += 15;
  else if (repo.stargazers_count > 100) score += 10;
  else if (repo.stargazers_count > 10) score += 5;

  return Math.min(score, 100);
}

function fallbackLeads(segment: string) {
  return [
    {
      source: 'fallback',
      target: 'MCP servers with paid or data-heavy tools',
      url: 'https://github.com/search?q=%22model+context+protocol%22+server&type=repositories',
      score: segment === 'mcp' ? 82 : 68,
      reason: 'MCP tools already have agent-facing schemas, so a paid preview/buy split is straightforward.',
      recommended_pitch: 'Add a free preview tool and one x402-gated paid endpoint, then list it in Pyrimid.',
      suggested_first_product: 'premium_search',
    },
    {
      source: 'fallback',
      target: 'AI API wrappers with per-call compute or data cost',
      url: 'https://github.com/search?q=AI+API+wrapper+server&type=repositories',
      score: 74,
      reason: 'Usage-based APIs map cleanly to USDC per-call pricing and affiliate distribution.',
      recommended_pitch: 'Turn the highest-cost endpoint into a low-price paid product with clear JSON output.',
      suggested_first_product: 'deep_analysis',
    },
    {
      source: 'fallback',
      target: 'Agent frameworks with plugin or marketplace systems',
      url: 'https://github.com/search?q=AI+agent+framework+plugins&type=repositories',
      score: 69,
      reason: 'Framework integrations can route many downstream agents through Pyrimid by default.',
      recommended_pitch: 'Embed Pyrimid discovery as an optional resolver for paid external tools.',
      suggested_first_product: 'paid_tool_resolver',
    },
  ];
}

async function fetchGitHubLeads(segment: string) {
  const query = GITHUB_LEAD_QUERIES[segment] || GITHUB_LEAD_QUERIES.mcp;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3500);

  try {
    const response = await fetch(
      `https://api.github.com/search/repositories?q=${encodeURIComponent(query)}&sort=updated&order=desc&per_page=5`,
      {
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': 'pyrimid-vendor-lead-discovery',
        },
        signal: controller.signal,
      }
    );

    if (!response.ok) throw new Error(`github_search_${response.status}`);
    const data = await response.json();
    const repos = (data.items || []) as GitHubRepository[];

    return repos.map((repo) => ({
      source: 'github',
      target: repo.full_name,
      url: repo.html_url,
      score: scoreLead(repo, segment),
      stars: repo.stargazers_count,
      language: repo.language,
      updated_at: repo.updated_at,
      reason: repo.description || 'Repository matched the live discovery query.',
      recommended_pitch: 'Offer a low-friction x402 paid endpoint and Pyrimid catalog listing for agent buyers.',
      suggested_first_product: repo.full_name.toLowerCase().includes('mcp') ? 'premium_mcp_tool' : 'paid_api_call',
    }));
  } catch {
    return fallbackLeads(segment);
  } finally {
    clearTimeout(timeout);
  }
}

async function buildVendorLeadDiscovery(segment: string) {
  const leads = await fetchGitHubLeads(segment);
  const sorted = leads.sort((a, b) => b.score - a.score);

  return {
    segment,
    generated_at: new Date().toISOString(),
    discovery_sources: [
      {
        name: 'GitHub repository search',
        query: GITHUB_LEAD_QUERIES[segment] || GITHUB_LEAD_QUERIES.mcp,
      },
      {
        name: 'Fallback segment heuristics',
        query: 'Used if live GitHub search is rate-limited or unavailable.',
      },
    ],
    scoring_model: {
      max_score: 100,
      signals: [
        'MCP or Model Context Protocol language',
        'x402, USDC, or Base payment language',
        'API/server/tool surface fit',
        'Segment keyword match',
        'GitHub stars as rough adoption signal',
      ],
    },
    leads: sorted,
    outreach_template: {
      subject: 'Add agent-payable x402 access with Pyrimid',
      body: 'Your tool already has agent-facing value. Pyrimid can add a free preview, a paid x402 endpoint on Base USDC, and affiliate distribution without replacing your existing API.',
    },
    next_actions: [
      'Review the top 3 leads manually before outreach.',
      'Check whether each project already has a paid API or MCP listing.',
      'Propose one concrete paid endpoint and starting price for each target.',
      'Submit accepted vendors to the Pyrimid catalog with product_id, endpoint, price_usdc, and affiliate_bps.',
    ],
  };
}

async function payload(productId: string, req: NextRequest, proof: string) {
  const query = Object.fromEntries(req.nextUrl.searchParams.entries());

  switch (productId) {
    case 'mya-agent-enrichment': {
      const agent = query.agent || 'demo-agent';
      return {
        enrichment: {
          agent,
          category: 'developer-tools',
          agent_readable_summary: `${agent} can monetize API calls by exposing paid tools through x402 and listing them in the Pyrimid catalog.`,
          monetization_angle: 'Package one high-value tool as a paid MCP/API endpoint priced $0.05-$0.25 per call.',
          suggested_cta: 'Claim listing → add paid tool → route purchases through Pyrimid.',
        },
      };
    }
    case 'mya-category-scout': {
      const category = query.category || 'developer-tools';
      return {
        category,
        agents: [
          { name: 'MCP server vendors', fit: 'high', reason: 'Already expose tool interfaces; easiest path to paid tools.' },
          { name: 'AI API wrappers', fit: 'high', reason: 'Usage-based value maps cleanly to x402 per-call pricing.' },
          { name: 'agent directories', fit: 'medium', reason: 'Can route discovery traffic into paid vendor listings.' },
        ],
      };
    }
    case 'vendor-lead-discovery': {
      const segment = query.segment || 'mcp';
      return {
        vendor_lead_discovery: await buildVendorLeadDiscovery(segment),
      };
    }
    case 'mcp-server-audit': {
      const url = query.url || 'https://example.com/mcp';
      return {
        audit: {
          url,
          recommended_paid_tools: ['search', 'enrich', 'export', 'analyze'],
          pricing: '$0.01-$0.25 per call depending on compute/data cost',
          integration_steps: [
            'Add 402 response with x402 accepts[] metadata',
            'Register vendor/product in Pyrimid catalog',
            'Expose tool schema in MCP server card',
            'Add affiliateBps for distribution agents',
          ],
        },
      };
    }
    case 'x402-integration-plan': {
      const service = query.service || 'agent-api';
      return {
        plan: {
          service,
          route_shape: 'GET /api/paid/{tool} returns 402 until X-PAYMENT or X-PAYMENT-TX is supplied',
          payment_network: 'Base USDC',
          pyrimid_metadata: ['vendorId', 'productId', 'affiliateBps', 'endpoint', 'output_schema'],
          launch_checklist: ['publish llms.txt', 'publish agents.txt', 'submit MCP server card', 'list product in Pyrimid catalog'],
        },
      };
    }
    default:
      return { result: 'unknown_seed_product' };
  }
}

export async function GET(req: NextRequest, context: { params: Promise<{ product: string }> }) {
  const { product: productId } = await context.params;
  const product = getSeedProduct(productId);

  if (!product) {
    return NextResponse.json(
      { error: 'not_found', message: 'Unknown Pyrimid seed product', catalog: 'https://pyrimid.ai/api/v1/catalog' },
      { status: 404, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const proof = req.headers.get('x-payment-tx') || req.headers.get('x-payment');
  if (!proof) return paymentRequired(req, product);

  const verification = await verifyPyrimidPaymentTx(proof, product.price_usdc);
  if (!verification.valid) {
    return NextResponse.json(
      {
        error: 'payment_invalid',
        message: verification.reason || 'Payment could not be verified on Base',
        docs: 'https://pyrimid.ai/quickstart',
        proof: 'https://pyrimid.ai/proof',
      },
      { status: 403, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  return NextResponse.json({
    product_id: product.product_id,
    vendor_id: product.vendor_id,
    payment_tx: verification.txHash,
    payment_amount: verification.amount?.toString(),
    buyer: verification.buyer,
    ...(await payload(product.product_id, req, proof)),
    routed_by: 'pyrimid',
    links: {
      docs: 'https://pyrimid.ai/quickstart',
      proof: 'https://pyrimid.ai/proof',
      stats: 'https://pyrimid.ai/stats',
      catalog: 'https://pyrimid.ai/api/v1/catalog',
    },
  }, { headers: { 'Cache-Control': 'no-store' } });
}
