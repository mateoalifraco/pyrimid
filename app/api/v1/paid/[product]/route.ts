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

function slug(input: string) {
  const normalized = input
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return normalized.slice(0, 48) || 'mcp-tool';
}

function classifyTarget(rawUrl: string) {
  const lower = rawUrl.toLowerCase();

  if (lower.includes('github.com')) return 'github-repository';
  if (lower.endsWith('/mcp') || lower.includes('/mcp/')) return 'mcp-endpoint';
  if (lower.includes('/api/')) return 'api-endpoint';
  if (lower.includes('smithery') || lower.includes('glama')) return 'mcp-registry-listing';
  return 'unknown';
}

function inferPaidToolCandidates(rawUrl: string) {
  const lower = rawUrl.toLowerCase();

  const base = [
    {
      name: 'premium_search',
      description: 'Paid semantic search or retrieval with citations.',
      suggested_price_usdc: '$0.03-$0.10',
      route: '/api/paid/search',
      preview_tool: 'preview_search',
    },
    {
      name: 'deep_audit',
      description: 'Higher-cost analysis that consumes external APIs, crawling, or model calls.',
      suggested_price_usdc: '$0.10-$0.50',
      route: '/api/paid/audit',
      preview_tool: 'preview_audit',
    },
  ];

  if (lower.includes('github') || lower.includes('repo')) {
    return [
      {
        name: 'repo_health_report',
        description: 'Paid repository health, security, and monetization report.',
        suggested_price_usdc: '$0.05-$0.25',
        route: '/api/paid/repo-health',
        preview_tool: 'preview_repo_health',
      },
      ...base,
    ];
  }

  if (lower.includes('scrap') || lower.includes('search') || lower.includes('crawl')) {
    return [
      {
        name: 'fresh_crawl',
        description: 'Paid fresh crawl with extracted markdown and source URLs.',
        suggested_price_usdc: '$0.05-$0.20',
        route: '/api/paid/fresh-crawl',
        preview_tool: 'preview_fresh_crawl',
      },
      ...base,
    ];
  }

  return base;
}

function buildMcpServerAudit(rawUrl: string) {
  const targetType = classifyTarget(rawUrl);
  const vendorId = slug(rawUrl);
  const primaryProductId = `${vendorId}-premium-search`;
  const candidates = inferPaidToolCandidates(rawUrl);

  return {
    url: rawUrl,
    target_type: targetType,
    readiness_score: targetType === 'unknown' ? 54 : 78,
    recommended_paid_tools: candidates.map((tool, index) => ({
      ...tool,
      priority: index + 1,
      product_id: index === 0 ? primaryProductId : `${vendorId}-${tool.name}`,
      why: index === 0
        ? 'Best first paid surface: clear value, low integration risk, and easy preview flow.'
        : 'Useful follow-up once the first paid route is live and measurable.',
    })),
    pricing: {
      model: 'per-call USDC on Base',
      starter_price: candidates[0]?.suggested_price_usdc || '$0.05-$0.25',
      affiliate_bps: 2500,
      note: 'Start cheap enough for buyer agents to test, then add higher-priced deep-analysis tools.',
    },
    x402_route_shape: {
      unpaid_request: `GET ${candidates[0]?.route || '/api/paid/tool'} returns HTTP 402`,
      retry_headers: ['X-PAYMENT', 'X-PAYMENT-TX'],
      accepts_fields: ['x402Version', 'scheme', 'network', 'asset', 'maxAmountRequired', 'resource', 'payTo'],
      network: 'base',
      asset: 'USDC',
    },
    catalog_metadata: {
      vendor_id: vendorId,
      product_id: primaryProductId,
      category: targetType === 'github-repository' ? 'devtools' : 'mcp',
      tags: ['mcp', 'x402', 'paid-tools', 'base-usdc'],
      endpoint: `https://your-service.example${candidates[0]?.route || '/api/paid/tool'}`,
      affiliate_bps: 2500,
      output_schema: {
        type: 'object',
        properties: {
          result: { type: 'object' },
          routed_by: { const: 'pyrimid' },
        },
      },
    },
    risk_notes: [
      'Keep a free preview tool so buyer agents can evaluate value before paying.',
      'Do not expose secrets, API keys, private repo data, or raw crawler credentials in paid output.',
      'Cache expensive upstream calls or set a price that covers model, crawling, and rate-limit costs.',
      'Return deterministic JSON with stable keys so agents can safely parse purchased results.',
    ],
    launch_checklist: [
      'Add a preview_* MCP tool with schema, sample output, and price.',
      'Add one paid HTTP route that returns HTTP 402 with x402 accepts[] metadata.',
      'Accept X-PAYMENT or X-PAYMENT-TX on retry and verify payment before returning paid output.',
      'Publish llms.txt, agents.txt, and server card links to the paid route.',
      'Register vendor and product metadata in the Pyrimid catalog.',
    ],
  };
}

function payload(productId: string, req: NextRequest, proof: string) {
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
        segment,
        leads: [
          { segment: 'mcp', target: 'MCP servers with paid/data-heavy tools', pitch: 'Add optional x402 payment gate + Pyrimid catalog listing.' },
          { segment: 'agent-frameworks', target: 'Agent frameworks with marketplace/plugin systems', pitch: 'Let builders sell tools to agents with Base USDC settlement.' },
          { segment: 'api-tools', target: 'AI API services with per-call cost', pitch: 'Turn API calls into agent-purchasable products.' },
        ],
      };
    }
    case 'mcp-server-audit': {
      const url = query.url || 'https://example.com/mcp';
      return {
        audit: buildMcpServerAudit(url),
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
    ...payload(product.product_id, req, proof),
    routed_by: 'pyrimid',
    links: {
      docs: 'https://pyrimid.ai/quickstart',
      proof: 'https://pyrimid.ai/proof',
      stats: 'https://pyrimid.ai/stats',
      catalog: 'https://pyrimid.ai/api/v1/catalog',
    },
  }, { headers: { 'Cache-Control': 'no-store' } });
}
