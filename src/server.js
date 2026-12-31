import './fonts-setup.js'; // first: pictures the server draws need fonts before anything draws text
import Fastify from 'fastify';
import cors from '@fastify/cors';
import multipart from '@fastify/multipart';
import { SignJWT, createRemoteJWKSet, jwtVerify } from 'jose';
import { registerGuard } from './guard.js';
import { createWatch } from './watch.js';
import { NODES as MAP_NODES, EDGES as MAP_EDGES, FLOWS as MAP_FLOWS } from './platform-map.js';
import { createHash, createHmac, timingSafeEqual, randomBytes, randomInt, randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream, mkdirSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { unlink, writeFile, mkdir, readFile, copyFile } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { gzip as gzipCb, gzipSync } from 'node:zlib';
import { promisify } from 'node:util';
import { basename, extname, join } from 'node:path';
import sharp from 'sharp';
import { migrate, pool, migratePackPictures, packBlobs, sweepPackPictures } from './db.js';
import { storedForm } from './pack-blobs.js';
import { registerPlatformPicturesRoutes } from './platform-pictures-routes.js';
import { sweepSummary } from './pack-blob-sweep.js';
import { setSink, recordRequest, trackJob, declareJob, trackedFetch, timed, reportError, snapshot as telemetrySnapshot, overallStatus } from './telemetry.js';
import { buildQueues, AUTO_RETRY_LIMIT } from './queues.js';
import { runSpecCheck, imageConfig, referencePhotos as packPhotos } from './check.js';
import { googleKeyProblem, checkGoogleKey } from './google-ai.js';
import { heroConfig, heroCandidates, pickHero, measureColours, snapColours, heroThumb, callJsonSchema, refineHero, HERO_APPROVE_MIN, HERO_REFINE_ROUNDS } from './studio.js';
import { reconcile, applyChanges, revertChanges, reviseFlag, flagRow, FLAG_SECTIONS } from './loop.js';
import { meshConfig, startMesh, pollMesh, fetchAsset, photoForMesh, stlInfo } from './mesh.js';
import { paymentFromOrder, clientForPayment, recordPayment, backfillTechPackPayments, paymentSyncStatus } from './payments.js';
import { registerMoneyRoutes } from './money-routes.js'
import { registerContractRoutes } from './contracts-routes.js'
import { screenIntake } from './intake-screen.js';
import { checkCaptcha, captchaConfig, CAPTCHA_FIELD } from './captcha.js';
import { registerSignatureRoutes } from './signatures.js'
import { makeViews, viewsToDraw, viewSketch, placeViews, isDrawnView } from './views.js'
import { registerFactoryRoutes } from './factories-routes.js'
import { registerProtoRoutes } from './proto-routes.js'
import { stubEdit } from './proto-build.js';
import { qbConfig as qbConfigOf } from './quickbooks.js'
import { moneyInvoicePdf } from './money-pdf.js'
import { receiptPdf, receiptEmail } from './receipt-pdf.js'
import { pdfName, disposition as pdfDisposition } from './pdf-name.js'
import { coverageChecks, coverageConfig, redactSecrets } from './platform-coverage.js'
import { createStaffGate } from './staff-gate.js';
import { createStaffAccess } from './staff-access.js';
import { registerStaffAccessRoutes } from './staff-access-routes.js';
import { registerTradingRoutes } from './trading-routes.js'; // the owners' family trading floor, shown in the console (the floor itself runs as its own services)
import { runChecks, configChecks, jobHealth, insights as platformInsights, classifyAiFailure, assistantAlertContent, probeAssistant, PROBE_MODEL } from './platform.js';
import { draftSnapshot, draftDiff, aggregateDiffs } from './learning.js';
import { renderColorways, mergeColorwayTiles } from './colorway.js';
import { makeColourways } from './panels.js';
import { cleanQuote, compareQuotes, defaultCompareQty } from './rfq.js';
import { cleanPartner, CARD_SCHEMA, CARD_SYSTEM, FIXTURE_CARD } from './booth.js';
import { draftElectronics, applyElectronicsDraft } from './elecdraft.js';
import { cutoutEnabled, cutoutProvider, cutoutFromPhoto, placeCutout } from './cutout.js';
import { registerSalesRoutes, seedSegments, syncHubContacts } from './sales-routes.js';
import { registerSalesEmailRoutes, seedTemplates } from './sales-email-routes.js';
import { registerBrandRoutes } from './brand-kit.js';
import { registerOnboardingRoutes, cleanHandle, staffHandle, joinLink, textFor } from './onboarding.js';
import { registerSalesAutomationRoutes, seedAutomations } from './sales-automations-routes.js';
import { processRuns } from './sales-automations-engine.js';
import { registerChatRoutes } from './chat-routes.js';
import { registerCommerceRoutes } from './commerce-routes.js';
import { registerStorePriceRoutes } from './store-price-routes.js';
import { registerStoreRunRoutes } from './store-run-routes.js';
import { registerHomeRoutes } from './home-routes.js';
import { cleanProject, softwareView, STAGE_KEYS, PROJECT_KINDS, newBuildFor } from './software.js';
import { registerPressRoutes, seedPress } from './press-routes.js';
import { registerSalesOpportunityRoutes } from './sales-opportunities-routes.js';
import { registerIntelRoutes, seedIntel } from './intel-routes.js';
import { registerIntelRoomRoutes, runRooms as intelRooms } from './intel-room.js';
import { registerLabRoutes, seedLab } from './lab-routes.js';
import { registerLabSalesRoutes } from './lab-sales-routes.js';
import { registerLabSignalRoutes } from './lab-signals-routes.js';
import { registerLabMarketRoutes } from './lab-market-routes.js';
import { PAGE_CC, IMMUTABLE_CC, versionAssets, isCurrentAsset, guardPage, sharedRule } from './page-cache.js';
import { askedSql } from './money.js'; // what an invoice asks for itself: its total less the deposits and credits it takes off
import { registerRaceRoutes } from './race-routes.js'; // City Circuit, the racing game on the shop: its files, wins and discount codes
import { moneyPaidSql, moneyPaidCountSql, roomMoneyPayments, roomMoneyInvoices, projectOrders } from './room-money.js'; // what a room paid on Money invoices (Stripe, by hand, QuickBooks), beside its store orders
import { registerLabConceptRoutes } from './lab-concept-routes.js';
import { registerLabViewRoutes } from './lab-view-routes.js';
import { registerLabShoeDrawRoutes } from './lab-shoe-draw-routes.js';
import { registerLabCatalogRoutes } from './lab-catalog-routes.js';
import { registerLabStudioRoutes } from './lab-studio-routes.js';
import { registerLabLibraryRoutes } from './lab-library-routes.js';
import { registerLabEmbRoutes } from './lab-emb-routes.js';
import { registerLabImageTrialRoutes } from './lab-image-trial-routes.js';
import { registerLabMaterialsRoutes } from './lab-materials-routes.js';
import { photoJpeg, photoShade } from './lab-photo-tint.js';
import { registerLabShareRoutes } from './lab-share-routes.js';
import { registerLabRangeRoutes } from './lab-range-routes.js';
import { registerLabTryonRoutes } from './lab-tryon-routes.js';
import { learnTaste } from './lab-taste.js';
import { compareSampleToDesign, findingsToCorrections } from './sample-compare.js';
import { labHandoff } from './lab-handoff.js';
import { registerLabClientRoutes } from './lab-client-routes.js';
import { registerLabFlatsRoutes } from './lab-flats-routes.js';
import { registerLabTripRoutes } from './lab-trip-routes.js';
import { registerMakeDemoRoutes } from './make-demo.js';
import { registerLabPatternRoutes } from './lab-pattern-routes.js';
import { registerLabAssemblyRoutes } from './lab-assembly-routes.js';
import { createArtService, registerLabArtRoutes } from './lab-art-routes.js';
import { createLabAccess } from './lab-access.js';
import { createLabPlans } from './lab-plans.js';
import { createStripe } from './stripe-payments.js';
import { registerLabSelfServeRoutes } from './lab-selfserve-routes.js';
import { registerRoomTeamRoutes } from './room-team-routes.js';
import { registerSampleFormRoutes } from './sample-form-routes.js';
import { registerMcpRoutes } from './mcp-routes.js';
import { registerTeamChatRoutes } from './team-chat-routes.js';
import { registerWorkspaceRoutes } from './workspace-routes.js';
import { registerOrderQuoteRoutes } from './order-quote-routes.js';
import { cleanAcceptSignature, signatureView, termsOf, TERMS as QUOTE_TERMS } from './order-quotes.js';
import { syncProductQuoteDeal, reconcileDeals } from './sales-deals.js';
import { registerProductSheetRoutes } from './product-sheet-routes.js';
import { registerRoomSitesRoutes } from './room-sites-routes.js';
import { createLive } from './live.js';
import { maskFor as flatMaskFor } from './lab-flat-mask.js';
import { purgeOld as labPurge } from './lab-scan.js';
import { runDue as intelRunDue, scorePending as intelScore, loadSettings as intelSettings, purgeOld as intelPurge } from './intel-engine.js';
import { registerBuildRoutes, seedBuilds, ensureHostedBuilds, backfillBuildRepos, moveBuildRepos, syncBuilds } from './builds-routes.js';
import { PAYOUTS_QUERY } from './shopify-payouts.js';
import { runSiteChecks, siteView } from './site-monitor.js';
import { shopifyConfigured, shopifyGraphql, SHOP_CONNECTION_QUERY, APP_SCOPES_QUERY, missingScopes, CUSTOMER_MEMBERSHIP_QUERY, CUSTOMER_BY_EMAIL_QUERY, exactCustomerMatch, ORDER_CUSTOMER_QUERY, DRAFT_ORDER_DELETE, VARIANTS_BULK_CREATE, VARIANTS_BULK_UPDATE, VARIANTS_BULK_DELETE, PRODUCT_SYNC_QUERY, PRODUCT_IDS_SYNC_QUERY, CUSTOMER_SYNC_QUERY, PRODUCT_CREATE, PRODUCT_UPDATE, DRAFT_ORDER_CREATE, DRAFT_INVOICE_SEND, DRAFT_ORDER_STATUS, requireNoUserErrors, OFFER_CONTEXT_QUERY, ORDER_TRANSACTIONS_QUERY, ORDER_CAPTURE, ORDER_CANCEL, requireNoOrderCancelErrors , ORDERS_PAID_QUERY } from './shopify.js';
import { latestProductQuote, productCommercials, projectFinancialRollups, clientProductTerms, draftOrderLinesForProducts } from './commercials.js';
import { normalizeSubmission, normalizeAmount, nextOfferState, consignmentView, formatCents } from './consign.js';
import { normalizeOfferSubmission, normalizeOfferAmount, nextOfferMove, offerView } from './offers.js';
import { cleanClientPack, clientPackView } from './techpack.js';
import { applyOusterDrop1 } from './ouster-drop1.js';
import { applyOusterPacks } from './ouster-drop1-packs.js';
import { applyOusterMake } from './ouster-drop1-make.js';
import { applyOusterGraphics } from './ouster-drop1-graphics.js';
import { missingViews, normalizeTechPack, seedTechPack, techPackCompleteness, publishedTechPackView, factoryActionsOn, setFactoryActions, FACTORY_VIEW_ONLY, normalizeVerification, techPackReadiness, emptyVerification, publishGate, isInlineImage, packStrings, mergeClientEdits, cardFieldsFromPack } from './techpack.js';
import { aiEnabled, vetMeasurements, draftFromPhotos, draftFromBrief, applyDraftToPack, productTypeLabel, AI_MODEL, translateStrings, TRANSLATION_LANGS, LANG_LABELS, locateProduct, cropToBox, draftLooksEmpty, NoProductError, completeMeasurements, locateCallouts, calloutCrop } from './ai.js';
import { planClientAccess, normalizeEmails, emailDomain } from './access.js';
import { applyFlow, MILESTONE_STATUSES, OWNERS, OWNER_LABELS } from './flow.js';
import { collectionPdf, vendorPdf } from './docs-pdf.js';
import { vaultReady, seal, open as unseal, fingerprint } from './vault.js';
import { validateVendor, bankParts, maskedBank, last4, revealAllowed, clientView as vendorClientView, adminView as vendorAdminView, PUBLIC_KEYS as VENDOR_PUBLIC } from './vendor.js';
import { listFiles, readItem, buildZip, refreshTechPackPdf, ensureAllPdfs } from './files.js';
import { listRoomFiles, listFactoryFiles, fileFor } from './room-files.js';
import { conceptRender, conceptPlacement } from './concept.js';
import { packDiff, diffSummary, carriedAcks } from './pack-diff.js';
import { buildShopifyExport, exportToShopify, planSummary } from './pack-export.js';
import { packSheets, toXlsx, toCsv, exportName, SHEET_KEYS } from './pack-sheets.js';
import { buildFactoryPackage } from './factory-package.js';
import { techPackPdf } from './tp-pdf.js';
import { appConfig, shopDomain, authorizeUrl, verifyOAuthQuery, verifyWebhook, newState, exchangeCode, sealer, SHOP_INFO_QUERY, UNINSTALL_WEBHOOK, merchantExec } from './shopify-merchant.js';
import { Readable } from 'node:stream';
import { cleanArt, artColours, printCheck, graphicCrop, parseImage } from './art.js';
import { nextFreeStep, nextPaidStep, nurtureEmail, marketingFooter, parseCaseStudies, pickCaseStudy, unsubscribeToken, validUnsubscribeToken } from './nurture.js';

const app = Fastify({ logger: true, bodyLimit: 1_000_000, trustProxy: true });
// every API route, counted as it is declared: the platform map shows the live number
// An async handler that answers with reply.send(…) and then returns nothing (`const v = await needViewer(req, reply); if (!v) return;`) used
// to be answered twice. The reply's onSend hooks below are async, so the reply is not yet "sent" when the handler's promise resolves with
// undefined, and Fastify sends that undefined as well: the person got the first answer, and the second threw "Cannot write headers after they
// are sent to the client", kept in the failure log as a server error on every signed-out request to such a route. So every async handler is
// wrapped: one that has already answered and returns nothing returns the reply, which is how Fastify is told the answer is on its way.
// (The onSend hook that marks a reply as answered is registered first and is synchronous, so it has run by the time send() returns.)
const ANSWERED = Symbol('answered');
app.addHook('onSend', (_req, reply, payload, done) => { reply[ANSWERED] = true; done(null, payload); });
app.addHook('onRoute', route => {
  const h = route.handler; if (typeof h !== 'function' || h.constructor.name !== 'AsyncFunction') return;
  route.handler = async function (req, reply) { const out = await h.call(this, req, reply); return out === undefined && reply[ANSWERED] ? reply : out; };
});
const apiRoutes=new Set();app.addHook('onRoute',r=>{if(String(r.url).startsWith('/v1/'))for(const m of [].concat(r.method))if(m!=='HEAD')apiRoutes.add(`${m} ${r.url}`)});
// Platform health: every answer is counted, and failures are kept in the database (the newest 500) so they survive a deploy.
app.addHook('onResponse', async (req, reply) => { try { recordRequest(req.routeOptions?.url || '(no route)', reply.statusCode, reply.elapsedTime); } catch {} });
setSink(async ({ source, level, message, detail }) => {
  await pool.query('insert into platform_events(source,level,message,detail) values($1,$2,$3,$4)', [source, level, String(message).slice(0, 500), detail || {}]);
  await pool.query('delete from platform_events where id in (select id from platform_events order by id desc offset 500)').catch(() => {});
  if (source === 'anthropic') { const kind = classifyAiFailure(message); if (kind) alertAssistantDown(kind, message).catch(err => app.log.warn({ err: err.message }, 'assistant alert failed')); }
});
const uploadDir = process.env.UPLOAD_DIR || './uploads';
mkdirSync(uploadDir, { recursive: true });
const secret = new TextEncoder().encode(process.env.JWT_SECRET || randomBytes(32).toString('hex'));
const allowedOrigins = (process.env.ALLOWED_ORIGINS || 'https://thefuturebasics.com,https://work.thefuturebasics.com,https://hub.thefuturebasics.com').split(',').map(x => x.trim());
const workHubUrl = process.env.WORK_HUB_URL || 'https://work.thefuturebasics.com';
const clientHubUrl = process.env.CLIENT_HUB_URL || 'https://hub.thefuturebasics.com';
// Tech pack colour renderings double as the product's visual when there is no Shopify image. They are served through a
// signed public URL so <img> tags can load them without a bearer token; the signature is derived from the server secret.
const renderingSig = id => createHash('sha256').update(`rendering:${id}:${Buffer.from(secret).toString('hex')}`).digest('hex').slice(0, 32);
// A factory's page and the pack links on it are not stored: they are worked out from the server secret, so staff can always copy the link again and the factory never needs a login.
// Only the hash of each is kept, so a link can be switched off (a pack link by revoking its share, the page by rotating it).
const factoryPageToken = (supplierId, epoch) => createHash('sha256').update(`factory-page:${supplierId}:${epoch}:${Buffer.from(secret).toString('hex')}`).digest('hex').slice(0, 32);
const factoryShareToken = shareId => createHash('sha256').update(`factory-share:${shareId}:${Buffer.from(secret).toString('hex')}`).digest('hex').slice(0, 32);
const inviteCode = id => createHash('sha256').update(`pack-invite:${id}:${Buffer.from(secret).toString('hex')}`).digest('hex').slice(0, 14);
const renderingUrl = id => `${clientHubUrl}/r/${id}/${renderingSig(id)}.jpg`;
// A product's card photo (staff press "Change photo" on its card): its own signed address, with the time it was set so a new one is fetched at once.
const cardPhotoSig = id => renderingSig(`card:${id}`);
const cardPhotoUrl = (id, at) => `${clientHubUrl}/cp/${id}/${cardPhotoSig(id)}.jpg?v=${new Date(at).getTime().toString(36)}`;
// photo_url (a card photo) comes before the Shopify image and the tech pack's picture wherever a product's picture is shown
const withRendering = row => row ? { ...row, rendering_url: row.has_rendering ? renderingUrl(row.id) : null, photo_url: row.card_photo_at ? cardPhotoUrl(row.id, row.card_photo_at) : null } : row;
// A pack has a cover image when it carries a colour rendering, or — for photo-start drafts — the uploaded reference photo in its first view.
const PACK_HAS_IMAGE_SQL = tp => `(coalesce(jsonb_array_length(coalesce(${tp}.published_data,${tp}.data)->'renderings'),0)>0 or coalesce(coalesce(${tp}.published_data,${tp}.data)->'sketches'->0->>'image','')<>'')`;
const HAS_RENDERING_SQL = `coalesce((select ${PACK_HAS_IMAGE_SQL('tp')} from tech_packs tp where tp.product_id=p.id),false) has_rendering,
  (select cp.updated_at from product_card_photos cp where cp.product_id=p.id) card_photo_at`;
const startProjectUrl = process.env.START_PROJECT_URL || 'https://thefuturebasics.com/pages/contact';
const intakeNotificationEmail = process.env.INTAKE_NOTIFICATION_EMAIL || 'kyle@thefuturebasics.com';
const googleClientId = process.env.GOOGLE_CLIENT_ID || '';
const googleClientSecret = process.env.GOOGLE_CLIENT_SECRET || '';
const googleRedirectUri = process.env.GOOGLE_REDIRECT_URI || `${workHubUrl}/v1/auth/google/callback`;
const googleSsoEnabled = Boolean(googleClientId && googleClientSecret);
const googleJwks = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));
const staffGate = createStaffGate(process.env, { log: app.log });
// which parts of the work console each person may open (src/staff-access.js): getSetting and setSetting are declared further down and only called once a request arrives
const staffAccess = createStaffAccess({ pool, getSetting: k => getSetting(k), setSetting: (k, v) => setSetting(k, v), env: process.env });

await app.register(cors, { origin: (origin, cb) => cb(null, !origin || allowedOrigins.includes(origin) || (origin==='null' && process.env.DEV_BYPASS_AUTH==='true')), credentials: true });
await app.register(multipart, {
  limits: { fileSize: Number(process.env.MAX_UPLOAD_BYTES || 25_000_000), files: 5, fields: 40 },
  attachFieldsToBody: false
});
// copy watch and export fingerprints (src/watch.js): before the compression below, so it reads and marks the file itself
const watch = createWatch({ pool, log: app.log }); await watch.ensure().catch(e => app.log.warn({ err: e.message }, 'copy watch tables not ready'));
app.addHook('onSend', watch.onSend);
// a script asked for with ?v=<the hash of its file> (the Studio names its scripts so, src/lab-studio.html) is the same until its file changes:
// the browser keeps it, and the code it compiled from it, instead of fetching and compiling it again on every visit
// The same holds for every shared script and stylesheet a page loads (/cue.css, /helper.js, /console-nav.js …): each page names them by
// fingerprint (versionAssets, below), and only a request under today's fingerprint is promised never to change (src/page-cache.js).
app.addHook('onSend', async (req, reply, payload) => { if (req.method === 'GET' && req.query?.v && reply.statusCode === 200 && isCurrentAsset(req.url.split('?')[0], req.query.v, STUDIO_SCRIPTS)) reply.header('cache-control', IMMUTABLE_CC); return payload; }); // (the Lab's gate, src/guard.js, then makes its own scripts private: kept by the browser, never by a shared cache)
app.addHook('onSend', async (_req, reply, payload) => {
  // a page names its shared files by fingerprint; one the browser keeps (PAGE_CC) also carries the signed-out guard (src/page-cache.js)
  if (_req.method === 'GET' && reply.statusCode === 200 && typeof payload === 'string' && /text\/html/i.test(String(reply.getHeader('content-type') || ''))) {
    payload = versionAssets(payload, STUDIO_SCRIPTS);
    if (String(reply.getHeader('cache-control') || '') === PAGE_CC) payload = guardPage(payload);
    reply.removeHeader('content-length');
  }
  reply
    .header('strict-transport-security', 'max-age=31536000')
    .header('content-security-policy', reply.getHeader('content-security-policy') || "upgrade-insecure-requests; default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob: https:; connect-src 'self' https://thefuturebasics.com; frame-ancestors 'none'; base-uri 'self'; form-action 'self'")
    .header('x-content-type-options', 'nosniff')
    .header('referrer-policy', reply.getHeader('referrer-policy') || 'strict-origin-when-cross-origin')
    .header('permissions-policy', reply.getHeader('permissions-policy') || 'camera=(), microphone=(), geolocation=()');
  // The pages and the pack data are text (a tech pack page is ~300 KB, a published pack with pictures several MB of JSON): compress what the browser can take, so a
  // factory on a phone connection waits for a fifth of it. Streams, PDFs and images are left as they are; nothing here changes what is sent, only how.
  const type = String(reply.getHeader('content-type') || ''), isText = /(json|html|javascript|css|svg|text\/)/i.test(type);
  reply.header('cache-control', sharedRule(reply.getHeader('cache-control'), reply.statusCode, isText)); // the CDN keeps only what a route marked public (src/page-cache.js)
  // An answer that has not changed is not sent again. A GET answer carries a fingerprint of its bytes (an ETag); the browser sends it back
  // the next time, and the same bytes are answered with 304, "use what you have": the Lab board's list (over a megabyte), a page's
  // scripts. The request is still checked and answered in full on the server (sign-in included), so nobody is shown another person's
  // copy and nothing is ever stale; only the sending is saved. Answers marked no-store, and ones that set their own ETag, are left alone.
  if (_req.method === 'GET' && reply.statusCode === 200 && (typeof payload === 'string' || Buffer.isBuffer(payload)) && isText && payload.length > 1400 && !reply.getHeader('etag')) {
    const cc = String(reply.getHeader('cache-control') || '');
    if (!/no-store/i.test(cc)) {
      const tag = `W/"${createHash('sha1').update(payload).digest('base64url').slice(0, 22)}"`;
      reply.header('etag', tag); if (!cc) reply.header('cache-control', 'private, no-cache');
      if (String(_req.headers['if-none-match'] || '').split(',').map(x => x.trim()).includes(tag)) { reply.code(304).removeHeader('content-length'); reply.removeHeader('content-type'); return null; }
    }
  }
  if ((typeof payload === 'string' || Buffer.isBuffer(payload)) && isText && payload.length > 1400 && /\bgzip\b/i.test(String(_req.headers['accept-encoding'] || '')) && !reply.getHeader('content-encoding')) {
    const body = await gzipAsync(payload, { level: 5 });
    reply.header('content-encoding', 'gzip').header('vary', 'Accept-Encoding').removeHeader('content-length');
    return body;
  }
  return payload;
});
const gzipAsync = promisify(gzipCb);

const hash = value => createHash('sha256').update(value).digest('hex');
const cleanName = value => basename(value).replace(/[^a-zA-Z0-9._-]/g, '-').slice(-160);
// what can be uploaded to a product's assets, a project, a room's All files or a request: artwork, documents, and a brand's fonts
const allowedExtensions = new Set(['.pdf','.ai','.eps','.png','.jpg','.jpeg','.svg','.zip','.doc','.docx','.xls','.xlsx','.csv','.ppt','.pptx','.txt','.otf','.ttf','.woff','.woff2']);
const ALLOWED_WORDS = 'Allowed: PDF, AI, EPS, PNG, JPG, SVG, ZIP, fonts (OTF, TTF, WOFF, WOFF2), Word, Excel, PowerPoint, CSV, TXT';
// a font is kept with its own type, whatever the browser called it (most send application/octet-stream), so it downloads as a font
const FONT_MIME = { '.otf': 'font/otf', '.ttf': 'font/ttf', '.woff': 'font/woff', '.woff2': 'font/woff2' };
const mimeOf = (name, given) => FONT_MIME[extname(String(name || '')).toLowerCase()] || given || 'application/octet-stream';
const intakeWindows = new Map();
function publicIntakeAllowed(ip,{bucket='intake',limit=5}={}){
  if(process.env.DEV_BYPASS_AUTH==='true')return true;
  const now=Date.now(),key=`${bucket}:${ip||'unknown'}`,current=intakeWindows.get(key);
  if(!current||now-current.startedAt>60*60*1000){intakeWindows.set(key,{startedAt:now,count:1});return true}
  current.count+=1;return current.count<=limit;
}
// Counts hits per key in a window; false once the limit is passed. Skipped in the test rig the same way publicIntakeAllowed is.
const throttles=new Map();
function throttle(key,{limit,windowMs}){
  if(process.env.DEV_BYPASS_AUTH==='true')return true;
  const now=Date.now(),cur=throttles.get(key);
  if(throttles.size>5000)for(const [k,v] of throttles)if(now-v.startedAt>v.windowMs)throttles.delete(k);
  if(!cur||now-cur.startedAt>windowMs){throttles.set(key,{startedAt:now,count:1,windowMs});return true}
  cur.count+=1;return cur.count<=limit;
}
const CODE_ASK={limit:5,windowMs:15*60*1000},CODE_GUESS={limit:5,windowMs:15*60*1000};
const tooManyCodes={error:'We already sent you a code — check your inbox (and spam), or wait a few minutes before asking for another.',code:'RATE_LIMITED'};
const tooManyGuesses={error:'Too many wrong codes. Wait a few minutes, then ask for a new code.',code:'RATE_LIMITED'};
// Only the digits count: a code pasted as "123 456" or with a stray space still works.
const cleanCode=v=>String(v??'').replace(/\D/g,'').slice(0,12);
const intakeValue=(fields,name,max=2000)=>String(fields[name]||'').trim().slice(0,max);
const intakeSlug=value=>String(value||'client').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,48)||'client';
const domainPattern = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const normalizeDomains = values => [...new Set((Array.isArray(values) ? values : [])
  .map(value => String(value || '').trim().toLowerCase().replace(/^@/, ''))
  .filter(Boolean))];
async function validateClientDomains(values, clientId = null) {
  const domains = normalizeDomains(values);
  const invalid = domains.filter(domain => !domainPattern.test(domain));
  if (invalid.length) throw Object.assign(new Error(`Invalid email domain: ${invalid.join(', ')}`), { statusCode: 400 });
  if (domains.includes('thefuturebasics.com')) {
    const owner = await pool.query("select id from clients where slug='future-basics'");
    if (!clientId || owner.rows[0]?.id !== clientId) throw Object.assign(new Error('thefuturebasics.com is reserved for Future Basics staff'), { statusCode: 409 });
  }
  if (domains.length) {
    const conflict = await pool.query(`select name,unnest(email_domains) domain from clients
      where ($1::uuid is null or id<>$1) and email_domains && $2::text[] limit 1`, [clientId, domains]);
    if (conflict.rowCount) throw Object.assign(new Error(`${conflict.rows[0].domain} already belongs to ${conflict.rows[0].name}`), { statusCode: 409 });
  }
  return domains;
}

// whether a client user was taken off their room's team (held for 20 seconds; the team routes forget a user the moment they change them)
const removedCache=new Map();
// a person's standing: taken off their room's team, moved to another room by Future Basics, or signed out everywhere (each ends the sessions they hold)
async function userState(id){if(!/^[0-9a-f-]{36}$/i.test(String(id||'')))return{removed:false,clientId:null,validAfter:0};const c=removedCache.get(id);if(c&&Date.now()-c.at<20000)return c;
  const u=(await pool.query('select removed_at,client_id,sessions_valid_after from users where id=$1',[id])).rows[0];const st={removed:Boolean(u?.removed_at),clientId:u?.client_id||null,validAfter:u?.sessions_valid_after?new Date(u.sessions_valid_after).getTime():0,at:Date.now()};removedCache.set(id,st);if(removedCache.size>5000)removedCache.clear();return st}
// a session issued before the person's "signed out everywhere" time, or in the same second (the token carries whole seconds, and the sign-out wins the tie)
const signedOut=(st,iat)=>Boolean(st.validAfter)&&Number(iat||0)<=Math.floor(st.validAfter/1000);
// the same standing for the Lab's page cookie (src/guard.js): it is a session too
async function sessionStillValid(p){const st=await userState(p?.sub);if(signedOut(st,p?.iat))return false;if(p?.role==='client'&&(st.removed||(st.clientId&&p.clientId&&st.clientId!==p.clientId)))return false;return true}
// sign every session of one person out, now
async function signOutEverywhere(id){await pool.query('update users set sessions_valid_after=now() where id=$1',[id]);forgetUser(id)}
const forgetUser=id=>removedCache.delete(id);
async function authenticate(req, reply) {
  const token = req.headers.authorization?.replace(/^Bearer\s+/i, '');
  if (!token) return reply.code(401).send({ error: 'Authentication required' });
  try { req.auth = (await jwtVerify(token, secret, { issuer: 'future-basics-client-hub' })).payload; }
  catch { return reply.code(401).send({ error: 'Invalid or expired session' }); }
  // A session handed out on /start vouches for nothing: nobody has proved they own that inbox. It works only until the
  // address is verified with a code (by whoever really owns it), after which it must sign in like everyone else.
  if(req.auth.unverified){const u=(await pool.query('select email_verified_at from users where id=$1',[req.auth.sub])).rows[0];if(!u||u.email_verified_at)return reply.code(401).send({error:'Invalid or expired session'})}
  if(req.auth.preview&&!['GET','HEAD','OPTIONS'].includes(req.method))return reply.code(403).send({error:'Client preview is read-only'});
  // signed out everywhere (by the person, or by Danielle or Kyle): a session from before then stops working at once
  if(!req.auth.preview&&signedOut(await userState(req.auth.sub),req.auth.iat))return reply.code(401).send({error:'This session was signed out. Sign in again.',code:'SIGNED_OUT'});
  // a teammate the room took off its team: the session they still hold stops working at once
  if(req.auth.role==='client'&&!req.auth.preview){const st=await userState(req.auth.sub);if(st.removed)return reply.code(401).send({error:'You are no longer on this room\'s team',code:'REMOVED'});
    // moved to another room (the work console's "Move them here"): the old room's session ends, and signing in again opens the new one
    if(st.clientId&&req.auth.clientId&&st.clientId!==req.auth.clientId)return reply.code(401).send({error:'Your room changed. Sign in again to open it.',code:'MOVED'})}
  // A staff session only counts when the request came through Cloudflare Access on the work console (see src/staff-gate.js).
  if(req.auth.role==='admin'&&staffGate){const gate=await staffGate.check(req);if(!gate.ok){if(staffGate.mode==='enforce')return reply.code(403).send({error:`Staff tools only open through ${workHubUrl.replace(/^https?:\/\//,'')} with your Cloudflare sign-in.`,code:'STAFF_GATE'});staffGate.report(req,gate.reason)}}
  // Danielle and Kyle decide who may open which module; every staff request is held to it (the shared client/staff routes too)
  if(req.auth.role==='admin'){const refused=await staffAccess.check(req);if(refused)return reply.code(refused.status).send(refused.body)}
}
async function adminOnly(req,reply){if(req.auth?.role!=='admin')return reply.code(403).send({error:'Future Basics admin access required'});}

function quoteReadiness(product,configuration,quote){
  const missing=[];
  if(!quote)missing.push('issued quote');
  else{
    if(quote.status!=='issued')missing.push('active issued quote');
    if(!(Number(quote.quantity)>0))missing.push('quantity');
    if(quote.wholesale_cents==null)missing.push('wholesale price');
    if(quote.srp_cents==null)missing.push('SRP');
  }
  if(!configuration)missing.push('product configuration');
  else{
    if(!['client-review','ready'].includes(configuration.status))missing.push('client-ready configuration');
    if(!(Number(configuration.moq)>0))missing.push('MOQ');
    if(!(Number(configuration.lead_time_days)>0))missing.push('lead time');
    if(!String(configuration.material||'').trim())missing.push('material');
    if(!String(configuration.decoration_method||'').trim())missing.push('decoration');
    if(!Array.isArray(configuration.colorways)||!configuration.colorways.length)missing.push('colorways');
    const sizedProduct=/(shirt|tee|jacket|hoodie|sweatshirt|pant|short|hat|cap|apparel|wear)/i.test(`${product.title||''} ${product.product_type||''}`);
    if(sizedProduct&&(!Array.isArray(configuration.sizes)||!configuration.sizes.length))missing.push('size run');
  }
  return {ready:missing.length===0,missing};
}

// Commercial math (productCommercials, projectFinancialRollups, clientProductTerms,
// draftOrderLinesForProducts) lives in ./commercials.js so it can be unit-tested and
// stays the single source of truth for the hub rollup, the PDF, and the draft invoice.

const formatMoney=value=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',minimumFractionDigits:0,maximumFractionDigits:2}).format(Number(value||0)/100);
async function productImageBuffer(source){
  try{
    const url=new URL(source);if(url.protocol!=='https:'||!/(^|\.)(shopify\.com|thefuturebasics\.com)$/.test(url.hostname))return null;
    const response=await fetch(url,{signal:AbortSignal.timeout(5000)});if(!response.ok)return null;
    const type=response.headers.get('content-type')||'';if(!/image\/(png|jpe?g)/i.test(type))return null;
    const data=Buffer.from(await response.arrayBuffer());return data.length<=10_000_000?data:null;
  }catch{return null}
}
async function projectCollectionPdf(client,project,products,quotes){
  const images=new Map();await Promise.all(products.map(async p=>{const img=p.shopify_image_url?await productImageBuffer(p.shopify_image_url):null;if(img)images.set(p.id,img)}));
  return collectionPdf({client,project,products,terms:p=>clientProductTerms(p,quotes),images});
}

async function sendCode(email, code) {
  if (process.env.RESEND_API_KEY) {
    const response = await trackedFetch('resend','https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: process.env.AUTH_FROM_EMAIL || 'Future Basics <hub@thefuturebasics.com>',
        to: [email], subject: 'Your Future Basics sign-in code',
        html: `<p>Your sign-in code is <strong>${code}</strong>. It expires in 10 minutes.</p>`
      })
    });
    if (!response.ok) throw new Error(`Email delivery failed: ${response.status}`);
  } else {
    app.log.warn({ email, code }, 'RESEND_API_KEY missing; login code logged for setup testing');
  }
}

const emailEscape=value=>String(value??'').replace(/[&<>'"]/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[char]));
async function sendIntakeNotification(intake,uploads){
  if(!process.env.RESEND_API_KEY){app.log.warn({projectId:intake.project.id,to:intakeNotificationEmail},'RESEND_API_KEY missing; project intake email not sent');return false}
  const data=intake.data,files=uploads.map(file=>file.original_name).filter(Boolean),rows=[['Company',data.companyName],['Contact',`${data.contactName} · ${data.email}${data.phone?' · '+data.phone:''}`],['Project',data.projectName],['Category',data.productCategory],['Quantity',data.targetQuantity],['Budget',data.budgetRange],['Target',data.targetDate],['Channels',data.channels],['Help requested',data.services],['Shopify',data.shopifyStatus]].filter(([,value])=>value);
  const response=await trackedFetch('resend','https://api.resend.com/emails',{method:'POST',headers:{Authorization:`Bearer ${process.env.RESEND_API_KEY}`,'Content-Type':'application/json'},body:JSON.stringify({
    from:process.env.AUTH_FROM_EMAIL||'Future Basics <hub@thefuturebasics.com>',to:[intakeNotificationEmail],reply_to:data.email,
    subject:`New project brief — ${data.companyName} / ${data.projectName}`,
    html:`<div style="font-family:Arial,sans-serif;color:#141416;max-width:720px"><p style="font-size:12px;letter-spacing:.14em;text-transform:uppercase">Future Basics · New project intake</p><h1>${emailEscape(data.projectName)}</h1>${rows.map(([label,value])=>`<p><strong>${emailEscape(label)}</strong><br>${emailEscape(value)}</p>`).join('')}<p><strong>Brief</strong><br>${emailEscape(data.projectBrief).replace(/\n/g,'<br>')}</p>${data.inspirationLinks?`<p><strong>Inspiration</strong><br>${emailEscape(data.inspirationLinks).replace(/\n/g,'<br>')}</p>`:''}${files.length?`<p><strong>Uploads</strong><br>${files.map(emailEscape).join('<br>')}</p>`:''}<p><a href="${workHubUrl}/clients/${intake.client.id}">Open the client room in Work</a></p></div>`
  })});
  if(!response.ok)throw new Error(`Project intake email delivery failed: ${response.status}`);return true;
}

// Future Basics hub emails to clients (intake confirmation, room activation). Resend-backed like the login code;
// without RESEND_API_KEY they log and return false so local runs never block on delivery.
const hubFromEmail=process.env.AUTH_FROM_EMAIL||'Future Basics <hub@thefuturebasics.com>';
// Test rig: with EMAIL_CAPTURE=1 nothing is sent; every email is kept (the last 300) and can be read at /v1/dev/outbox, so a journey can check who was told what.
const emailOutbox=[];
app.get('/v1/dev/outbox',async(req,reply)=>{
  if(process.env.EMAIL_CAPTURE!=='1')return reply.code(404).send({error:'Not found'});
  const to=String(req.query?.to||'').toLowerCase(),since=Number(req.query?.since)||0;
  return {emails:emailOutbox.filter(e=>e.at>=since&&(!to||e.to===to)).map(e=>({to:e.to,subject:e.subject,at:e.at,attachments:e.attachments||[],html:e.html.slice(0,6000),text:e.html.replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim().slice(0,600),links:[...e.html.matchAll(/href="([^"]+)"/g)].map(m=>m[1].replace(/&amp;/g,'&'))}))};
});
// attachments: [{ filename, content: Buffer }] (a receipt's PDF); the outbox keeps their names and sizes
async function sendHubEmail({to,subject,html,replyTo,from,headers,attachments}){
  const files=(attachments||[]).filter(a=>a&&a.filename&&a.content);
  if(process.env.EMAIL_CAPTURE==='1'){emailOutbox.push({to:String(to).toLowerCase(),subject,html,at:Date.now(),attachments:files.map(a=>({filename:a.filename,bytes:Buffer.byteLength(a.content),head:Buffer.from(a.content).subarray(0,5).toString('latin1')}))});if(emailOutbox.length>300)emailOutbox.shift();return true}
  if(!process.env.RESEND_API_KEY){app.log.warn({to,subject},'RESEND_API_KEY missing; hub email not sent');return false}
  const response=await trackedFetch('resend','https://api.resend.com/emails',{method:'POST',headers:{Authorization:`Bearer ${process.env.RESEND_API_KEY}`,'Content-Type':'application/json'},
    body:JSON.stringify({from:from||hubFromEmail,to:[to],reply_to:replyTo||intakeNotificationEmail,subject,html,...(headers?{headers}:{}),...(files.length?{attachments:files.map(a=>({filename:a.filename,content:Buffer.from(a.content).toString('base64')}))}:{})})});
  if(!response.ok)throw new Error(`Hub email delivery failed: ${response.status}`);return true;
}
const hubButton=(href,label)=>`<p style="margin:24px 0"><a href="${emailEscape(href)}" style="display:inline-block;padding:14px 22px;border-radius:999px;background:#141416;color:#fff;text-decoration:none;font-weight:600">${emailEscape(label)}</a></p>`;
const hubEmailShell=(title,body)=>`<div style="font-family:Arial,Helvetica,sans-serif;color:#141416;max-width:640px;line-height:1.5"><div style="line-height:0;margin:0 0 12px"><span style="display:inline-block;width:50px;height:4px;border-radius:2px;background:#141416;vertical-align:middle"></span><span style="display:inline-block;width:8px;height:8px;border-radius:4px;background:#4bff9a;margin-left:5px;vertical-align:middle"></span></div><p style="font-size:11px;letter-spacing:.16em;text-transform:uppercase;color:#717177;margin:0">Future Basics · Client hub</p><h1 style="font-size:24px;margin:8px 0 18px">${emailEscape(title)}</h1>${body}<p style="margin-top:32px;font-size:12px;color:#717177">Future Basics · product development, from brief to delivery · reply to this email to reach us.</p></div>`;
// Handoff emails. Staff hear when a client acts; the client's contact hears when something waits on them. A delivery problem is
// logged and never fails the action that triggered it (the console notice and the hub panel still show it).
const staffEmail=process.env.STAFF_NOTIFICATION_EMAIL||intakeNotificationEmail;
async function notifyStaff(subject,body){
  try{return await sendHubEmail({to:staffEmail,subject,html:hubEmailShell(subject,body)})}catch(e){app.log.warn({err:e.message,subject},'staff email not sent');return false}
}
// Something a client did that Future Basics must not miss (a request, a message): an email to the staff address and to the room's owner, and a
// notification in the work console. It never fails the client's action.
async function notifyRoomStaff(clientId,{subject,body,link,type,title,entityType,entityId}){
  try{
    const c=(await pool.query(`select c.name,u.email owner_email from clients c left join users u on u.id=c.owner_id where c.id=$1`,[clientId])).rows[0];
    if(type)await pool.query('insert into notifications(client_id,type,title,entity_type,entity_id) values($1,$2,$3,$4,$5)',[clientId,type,String(title||subject).slice(0,300),entityType||null,entityId||null]).catch(()=>{});
    const to=[...new Set([staffEmail,c?.owner_email].filter(Boolean).map(e=>String(e).toLowerCase()))];
    const html=hubEmailShell(subject,`${body}${link?`<p><a href="${link}" style="display:inline-block;padding:10px 18px;border-radius:999px;background:#111;color:#fff;text-decoration:none">Open it in the work console</a></p>`:''}`);
    let sent=0;for(const addr of to){try{if(await sendHubEmail({to:addr,subject,html}))sent++}catch(e){app.log.warn({err:e.message,subject},'staff email not sent')}}
    if(!sent)app.log.warn({clientId,subject},'no staff email went out for a client action');
    return sent;
  }catch(e){app.log.warn({err:e.message,clientId,subject},'staff notice failed');return 0}
}
async function notifyClientContact(clientId,{subject,title,body,replyTo}){
  try{
    const c=(await pool.query('select slug,contact_email,contact_name from clients where id=$1',[clientId])).rows[0];
    if(!c?.contact_email||c.slug==='future-basics')return false;
    const first=String(c.contact_name||'').split(' ')[0]||'there';
    return await sendHubEmail({to:c.contact_email,subject,replyTo,html:hubEmailShell(title||subject,`<p>Hi ${emailEscape(first)},</p>${body}<p style="font-size:12px;color:#717177">Sign in with your work email — no password, we send a six-digit code.</p>`)});
  }catch(e){app.log.warn({err:e.message,clientId,subject},'client email not sent');return false}
}
// Tell a factory it is its turn: by email to the link's own address or the supplier's, with the pack link when it can be worked out again
// (assigned and referred packs). It never fails the action that triggered it.
async function emailFactoryShare(shareId,{subject,intro,button='Open the tech pack'}){
  try{
    const r=(await pool.query(`select s.id,s.label,s.email,s.assigned,s.referral,s.revoked_at,s.expires_at,su.contact_email from tech_pack_shares s left join suppliers su on su.id=s.supplier_id where s.id=$1`,[shareId])).rows[0];
    if(!r||r.revoked_at||(r.expires_at&&new Date(r.expires_at)<new Date()))return false;
    const to=String(r.email||r.contact_email||'').trim().toLowerCase();if(!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(to))return false;
    const link=(r.assigned||r.referral)?`${clientHubUrl}/tp/${factoryShareToken(r.id)}`:null;
    return await sendHubEmail({to,replyTo:intakeNotificationEmail,subject,html:hubEmailShell(subject,`<p>Hello ${emailEscape(r.label)},</p>${intro}${link?hubButton(link,button):'<p>Open your tech pack link to see it.</p>'}<p style="font-size:12px;color:#717177">Free, no account needed. The page can switch language at the top. Reply to this email with any questions.</p>`)});
  }catch(e){app.log.warn({err:e.message,shareId},'factory email not sent');return false}
}
// A customer who started through a factory's link: once their pack is published the factory gets a quotation link and an email, at once and
// without waiting for it to open its page. (The page also makes the link if it is opened first.)
async function provisionReferralShare(tpId){
  const r=(await pool.query(`select c.acquisition->>'partnerId' pid,p.title from tech_packs tp join products p on p.id=tp.product_id join clients c on c.id=p.client_id where tp.id=$1`,[tpId])).rows[0];
  if(!r?.pid||!UUID_RE.test(r.pid))return false;
  const partner=(await pool.query('select * from partners where id=$1',[r.pid])).rows[0];if(!partner)return false;
  const sup=await supplierForPartner(partner),name=(await pool.query('select name from suppliers where id=$1',[sup])).rows[0]?.name||partner.company;
  if((await pool.query('select 1 from tech_pack_shares where tech_pack_id=$1 and supplier_id=$2 and referral',[tpId,sup])).rowCount)return false;
  const sid=randomUUID(),ins=await pool.query(`insert into tech_pack_shares(id,tech_pack_id,token_hash,label,kind,supplier_id,referral) values($1,$2,$3,$4,'quote',$5,true) on conflict do nothing returning id`,[sid,tpId,hash(factoryShareToken(sid)),name,sup]);
  if(!ins.rowCount)return false;
  await emailFactoryShare(sid,{subject:`A customer's tech pack is ready for your quote: ${r.title}`,intro:`<p>A customer who started through your link has a tech pack ready: <strong>${emailEscape(r.title)}</strong>. Future Basics has checked and published it. Read it and send your price. The customer's details stay with Future Basics.</p>`,button:'Open the tech pack and quote'});
  return true;
}
// After a publish: a referring factory gets its first link; a factory holding an older version is told a new one replaces it.
// A new version reaches a factory when the factory can open it. A link for quotation shows the newest version at once, so it is told at publish. A link to read and
// countersign keeps showing the version the client approved until the client approves the new one, so that factory is told then (factoriesAfterClientApproval), never
// about a version it cannot see yet. Either way the email says what changed, taken from the revision written at publish.
function versionEmailIntro(tp,title,kind){
  const last=(Array.isArray(tp.revisions)?tp.revisions:[]).find(r=>Number(r.version)===Number(tp.version))||{},all=last.changes||[];
  const items=all.slice(0,6).map(c=>`<li><strong>${emailEscape(c.section)}</strong> · ${emailEscape(c.label)}${c.to?`: ${emailEscape(c.from?c.from+' → ':'')}${emailEscape(c.to)}`:c.kind==='removed'?' (removed)':''}</li>`).join(''),more=all.length>6?`<li>…and ${all.length-6} more, listed at the top of the pack.</li>`:'';
  return `<p>Version ${tp.version} of <strong>${emailEscape(title)}</strong> replaces the one you have${last.summary?`. ${emailEscape(last.summary)}`:'.'}</p>${items?`<ul>${items}${more}</ul>`:''}<p>Open it${kind==='review'?', acknowledge the callouts that changed (the ones that did not change are still acknowledged), then countersign when Future Basics has signed':' and update your quote if it changes your price'}.</p>`;
}
async function factoriesAfterPublish(tp,title){
  try{
    await provisionReferralShare(tp.id);
    if(Number(tp.version)>1){
      const rows=(await pool.query(`select id,kind from tech_pack_shares where tech_pack_id=$1 and kind='quote' and revoked_at is null and waived_at is null and (expires_at is null or expires_at>now())`,[tp.id])).rows;
      for(const r of rows)await emailFactoryShare(r.id,{subject:`New version of ${title}: v${tp.version}`,intro:versionEmailIntro(tp,title,r.kind)});
    }
  }catch(e){app.log.warn({err:e.message,packId:tp.id},'factories not told about the publish')}
}
// The client approved a version: the factories that read and countersign can now open it, so this is when they are told it is there.
async function factoriesAfterClientApproval(tpId,title){
  try{
    const tp=(await pool.query('select id,version,revisions from tech_packs where id=$1',[tpId])).rows[0];if(!tp||Number(tp.version)<2)return;
    const rows=(await pool.query(`select id,kind from tech_pack_shares where tech_pack_id=$1 and kind='review' and revoked_at is null and waived_at is null and (expires_at is null or expires_at>now())`,[tpId])).rows;
    for(const r of rows)await emailFactoryShare(r.id,{subject:`New version of ${title}: v${tp.version}`,intro:versionEmailIntro(tp,title,r.kind)});
  }catch(e){app.log.warn({err:e.message,packId:tpId},'factories not told the client approved')}
}
// Future Basics has signed: a factory assigned to produce it (read and sign) is next, and is told so.
async function factoriesAfterBrandSign(tpId,title,version){
  try{
    const rows=(await pool.query(`select id from tech_pack_shares where tech_pack_id=$1 and kind='review' and revoked_at is null and (expires_at is null or expires_at>now())`,[tpId])).rows;
    for(const r of rows)await emailFactoryShare(r.id,{subject:`Ready for you to countersign: ${title}`,intro:`<p>The tech pack for <strong>${emailEscape(title)}</strong> (version ${version}) is approved by the client and signed by Future Basics. It is your turn: acknowledge each callout, then countersign to confirm you can make it to spec.</p>`,button:'Open the tech pack and countersign'});
  }catch(e){app.log.warn({err:e.message,packId:tpId},'factories not told it is their turn')}
}
// The assistant stopping for a reason only we can fix (empty credit, a rejected key) emails staff once, then stays quiet for a few hours
// so a stuck queue is one email, not hundreds. The slot is claimed before sending so failures landing together send one; a delivery that
// errors gives it back. With no email service configured it only logs: the Platform page shows that on its own.
const platformAlertEmail=process.env.PLATFORM_ALERT_EMAIL||intakeNotificationEmail,AI_ALERT_COOLDOWN_HOURS=Number(process.env.AI_ALERT_COOLDOWN_HOURS)||6;
async function alertAssistantDown(kind,message){
  const key=`aiAlert:${kind}`;
  const claim=await pool.query(`insert into app_settings(key,value) values($1,$2) on conflict(key) do update set value=excluded.value,updated_at=now() where app_settings.updated_at<now()-make_interval(hours=>$3) returning key`,[key,JSON.stringify({kind,at:new Date().toISOString()}),AI_ALERT_COOLDOWN_HOURS]);
  if(!claim.rowCount)return false;
  try{
    const affected=(await pool.query(`select count(*)::int n from tech_packs where ai_status='failed' and ai_error ilike '%on our side%'`)).rows[0].n;
    const a=assistantAlertContent({kind,message,affected,consoleUrl:workHubUrl,platformUrl:`${workHubUrl}/platform`});
    return await sendHubEmail({to:platformAlertEmail,subject:a.subject,html:hubEmailShell(a.headline,`<p>${emailEscape(a.intro)}</p><p><strong>What customers see.</strong> ${emailEscape(a.customers)}</p><p><strong>What to do</strong></p><ol>${a.steps.map(t=>`<li>${emailEscape(t)}</li>`).join('')}</ol><p>${emailEscape(a.waiting)}</p>${hubButton(a.platformUrl,'Open the Platform page')}<p style="color:#717177;font-size:12px">What Anthropic said: ${emailEscape(a.quote)}<br>Sent once, then not again for ${AI_ALERT_COOLDOWN_HOURS} hours while this lasts.</p>`)});
  }catch(e){await pool.query('delete from app_settings where key=$1',[key]).catch(()=>{});throw e}
}
async function sendIntakeConfirmation(intake){
  const d=intake.data,rows=[['Project',d.projectName],['Product',d.productCategory],['Quantity',d.targetQuantity],['Budget',d.budgetRange],['Target date',d.targetDate]].filter(([,v])=>v);
  return sendHubEmail({to:d.email,subject:`We have your brief — ${d.projectName}`,html:hubEmailShell('We have your brief',
    `<p>Hi ${emailEscape(d.contactName.split(' ')[0]||d.contactName)},</p><p>Thanks — your brief for <strong>${emailEscape(d.projectName)}</strong> is in. Here is what happens next:</p>
    <ol><li>We read it and reply within two business days, usually with a few questions.</li><li>You get an email the moment your private project room is ready — one place for the brief, concepts, tech packs, samples, quotes and our shared thread.</li><li>From there every product moves brief → concept → tech pack → sample → production, and you approve each step in the room.</li></ol>
    <p style="font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:#717177;margin-top:24px">What you sent</p>${rows.map(([l,v])=>`<p style="margin:4px 0"><strong>${emailEscape(l)}:</strong> ${emailEscape(v)}</p>`).join('')}<p style="margin-top:12px;white-space:pre-wrap">${emailEscape(d.projectBrief)}</p>`)});
}
async function clientForEmail(email,q=pool){
  const domain=emailDomain(email);
  // the room that lists the address wins over a room that only claims its domain; ties go to the room the person is already in, then the oldest
  return (await q.query(`select c.* from clients c where c.status='active' and (($1<>'' and $1=any(c.email_domains)) or $2=any(array(select lower(x) from unnest(coalesce(c.allowed_emails,'{}')) x)))
    order by ($2=any(array(select lower(x) from unnest(coalesce(c.allowed_emails,'{}')) x))) desc, exists(select 1 from users u where lower(u.email)=$2 and u.client_id=c.id and u.removed_at is null) desc, c.created_at limit 1`,[domain,email])).rows[0]||null;
}

async function storeAssetVersion(asset,userId,part,notes,role=null){
  const originalName=cleanName(part.filename);if(!allowedExtensions.has(extname(originalName).toLowerCase()))throw Object.assign(new Error(ALLOWED_WORDS),{statusCode:415});
  const storageName=`${randomBytes(18).toString('hex')}-${originalName}`,path=join(uploadDir,storageName);
  const client=await pool.connect();
  try{
    await pipeline(part.file,createWriteStream(path,{flags:'wx'}));
    await client.query('begin');
    const version=(await client.query(`update assets set current_version=current_version+1,
      status=case when status='approved' then 'working' else status end,updated_at=now() where id=$1 returning current_version`,[asset.id])).rows[0].current_version;
    const row=(await client.query(`insert into asset_versions(asset_id,uploader_id,version,original_name,storage_name,mime_type,size_bytes,notes,uploader_role)
      values($1,$2,$3,$4,$5,$6,$7,$8,$9) returning *`,[asset.id,userId,version,originalName,storageName,mimeOf(originalName,part.mimetype),part.file.bytesRead,notes||null,role])).rows[0];
    await client.query('commit');return row;
  }catch(error){await client.query('rollback').catch(()=>{});await unlink(path).catch(()=>{});throw error}finally{client.release()}
}

async function storeProjectFile(project,userId,uploaderRole,part,messageId=null){
  const originalName=cleanName(part.filename);if(!allowedExtensions.has(extname(originalName).toLowerCase()))throw Object.assign(new Error(ALLOWED_WORDS),{statusCode:415});
  const storageName=`${randomBytes(18).toString('hex')}-${originalName}`,path=join(uploadDir,storageName);
  try{
    await pipeline(part.file,createWriteStream(path,{flags:'wx'}));
    return (await pool.query(`insert into project_files(project_id,client_id,message_id,uploader_id,uploader_role,original_name,storage_name,mime_type,size_bytes)
      values($1,$2,$3,$4,$5,$6,$7,$8,$9) returning *`,[project.id,project.client_id,messageId,userId,uploaderRole,originalName,storageName,mimeOf(originalName,part.mimetype),part.file.bytesRead])).rows[0];
  }catch(error){await unlink(path).catch(()=>{});throw error}
}

app.get('/health', async () => {
  await pool.query('select 1');
  return { ok: true, service: 'client-hub-api' };
});

// What the brief form needs to know before it is filled in: the captcha's public site key, or none while the captcha is off.
app.get('/v1/public/intake-config',async(req,reply)=>{
  const cap=captchaConfig();reply.header('cache-control','public, max-age=300');
  return {captcha:cap.on?{provider:cap.provider,siteKey:cap.siteKey,field:CAPTCHA_FIELD}:null};
});
app.post('/v1/public/intakes',async(req,reply)=>{
  if(!publicIntakeAllowed(req.ip))return reply.code(429).send({error:'Too many submissions. Please try again in an hour.'});
  const fields={},uploads=[];let intake=null,spam=false;
  const createIntake=async()=>{
    if(intake||spam)return intake;
    spam=Boolean(intakeValue(fields,'companyFax',200));if(spam)return null;
    // the captcha (src/captcha.js), once its keys are set; a failed one is refused with words a person can act on, and nothing is kept
    const cap=await checkCaptcha(fields[CAPTCHA_FIELD],req.ip,{log:app.log});
    if(!cap.ok)throw Object.assign(new Error(cap.error),{statusCode:400,captcha:true});
    const companyName=intakeValue(fields,'companyName',140),contactName=intakeValue(fields,'contactName',140),email=intakeValue(fields,'email',200).toLowerCase();
    const projectName=intakeValue(fields,'projectName',160)||`${companyName} launch`,projectBrief=intakeValue(fields,'projectBrief',6000);
    if(companyName.length<2||contactName.length<2||!/^\S+@\S+\.\S+$/.test(email)||projectBrief.length<20)
      throw Object.assign(new Error('Company, contact, business email, and a project brief of at least 20 characters are required.'),{statusCode:400});
    const data={companyName,contactName,email,phone:intakeValue(fields,'phone',80),websiteUrl:intakeValue(fields,'websiteUrl',300),projectName,
      productCategory:intakeValue(fields,'productCategory',160),projectBrief,audience:intakeValue(fields,'audience',1000),targetQuantity:intakeValue(fields,'targetQuantity',120),
      budgetRange:intakeValue(fields,'budgetRange',120),targetDate:intakeValue(fields,'targetDate',40),channels:intakeValue(fields,'channels',600),
      services:intakeValue(fields,'services',600),shopifyStatus:intakeValue(fields,'shopifyStatus',300),inspirationLinks:intakeValue(fields,'inspirationLinks',1500),
      referralSource:intakeValue(fields,'referralSource',300),notes:intakeValue(fields,'notes',3000),submittedAt:new Date().toISOString()};
    // a fake prospect (a bot, or someone selling to us) is held for review: no room, no lead, and no email to the address it gave (src/intake-screen.js)
    const sc=screenIntake(data);
    if(sc.spam){spam=true;await pool.query(`insert into intake_screened(data,score,reasons,ip) values($1,$2,$3,$4)`,[JSON.stringify(data),sc.score,sc.reasons,String(req.ip||'').slice(0,64)]).catch(e=>app.log.warn({err:e.message},'a held intake was not recorded'));return null}
    intake=await saveIntake(data);return intake;
  };
  for await(const part of req.parts()){
    if(part.type==='file'){
      await createIntake();
      if(spam){for await(const _chunk of part.file){};continue}
      uploads.push(await storeProjectFile(intake.project,null,'client',part,intake.message.id));
    }else fields[part.fieldname]=part.value;
  }
  await createIntake();
  // held: answered like a sent brief (the same words, no ids), so a bot learns nothing
  if(spam)return reply.code(202).send({ok:true,message:'Your project brief is in. Future Basics will review it and follow up by email.'});
  let notificationEmailSent=false,confirmationEmailSent=false;
  try{notificationEmailSent=await sendIntakeNotification(intake,uploads)}catch(error){app.log.error({error,projectId:intake.project.id,to:intakeNotificationEmail},'Project intake was saved but notification email failed')}
  try{confirmationEmailSent=await sendIntakeConfirmation(intake)}catch(error){app.log.error({error,projectId:intake.project.id,to:intake.data.email},'Project intake was saved but confirmation email failed')}
  return reply.code(201).send({ok:true,clientId:intake.client.id,projectId:intake.project.id,requestId:intake.request.id,files:uploads.length,
    notificationEmail:intakeNotificationEmail,notificationEmailSent,confirmationEmailSent,
    message:'Your project brief is in. Future Basics will review it and follow up by email.'});
});
// A brief from the website, saved: the lead's room (the lead with that email again, or a new one), the project, the intake request and the first message.
async function saveIntake(data){
  const {companyName,contactName,email,projectName,projectBrief}=data;
  const details=[`Product / category: ${data.productCategory||'Not specified'}`,`Project brief: ${data.projectBrief}`,`Audience: ${data.audience||'Not specified'}`,
    `Target quantity: ${data.targetQuantity||'Not specified'}`,`Budget: ${data.budgetRange||'Not specified'}`,`Target launch: ${data.targetDate||'Not specified'}`,
    `Channels: ${data.channels||'Not specified'}`,`Help requested: ${data.services||'Not specified'}`,`Shopify: ${data.shopifyStatus||'Not specified'}`,
    `Inspiration: ${data.inspirationLinks||'Not specified'}`,`Referral: ${data.referralSource||'Not specified'}`,`Additional notes: ${data.notes||'None'}`].join('\n');
    const db=await pool.connect();
    try{
      await db.query('begin');
      let client=(await db.query(`select * from clients where status='lead' and lower(contact_email)=lower($1) order by created_at desc limit 1`,[email])).rows[0];
      if(client){
        client=(await db.query(`update clients set name=$1,contact_name=$2,contact_phone=coalesce(nullif($3,''),contact_phone),website_url=coalesce(nullif($4,''),website_url),
          notes=$5 where id=$6 returning *`,[companyName,contactName,data.phone,data.websiteUrl,`Latest website intake · ${projectName}`,client.id])).rows[0];
      }else{
        const slug=intakeSlug(companyName);
        for(let attempt=0;attempt<8&&!client;attempt++){ // a taken slug means another try with a longer suffix, never an error for the person filling in the form
          const candidate=attempt===0?slug:`${slug.slice(0,40)}-${randomBytes(attempt<4?3:5).toString('hex')}`;
          client=(await db.query(`insert into clients(slug,name,status,contact_name,contact_email,contact_phone,website_url,notes)
            values($1,$2,'lead',$3,$4,$5,$6,$7) on conflict(slug) do nothing returning *`,[candidate,companyName,contactName,email,data.phone||null,data.websiteUrl||null,`Website intake · ${projectName}`])).rows[0]||null;
        }
        if(!client)throw new Error('could not find a free room name');
      }
      const project=(await db.query(`insert into projects(client_id,name,status,milestone,target_date) values($1,$2,'intake','Brief',$3)
        on conflict(client_id,name) do update set status='intake',milestone='Brief',target_date=coalesce(excluded.target_date,projects.target_date),updated_at=now() returning *`,
        [client.id,projectName,data.targetDate||null])).rows[0];
      const request=(await db.query(`insert into requests(client_id,project_id,type,title,details,status,due_date,intake_data)
        values($1,$2,'project-intake',$3,$4,'submitted',$5,$6) returning *`,[client.id,project.id,`New project intake — ${projectName}`,details,data.targetDate||null,JSON.stringify(data)])).rows[0];
      const message=(await db.query(`insert into project_messages(project_id,client_id,author_role,body) values($1,$2,'client',$3) returning *`,
        [project.id,client.id,`${contactName} submitted a new project brief. ${projectBrief}`.slice(0,5000)])).rows[0];
      await db.query(`insert into notifications(client_id,type,title,entity_type,entity_id) values($1,'public-intake',$2,'project',$3)`,
        [client.id,`New project intake from ${companyName}: ${projectName}`,project.id]);
      await db.query('commit');return {client,project,request,message,data};
    }catch(error){await db.query('rollback');throw error}finally{db.release()}
}

// Someone who asked for a sign-in code and was turned away. A website lead is waiting at the door, so staff get one email per lead per day;
// an email we have never seen is only listed in the console (it is often a client using a different address than the one on their room).
async function noteSigninAttempt({email,clientId,kind}){
  await pool.query(`insert into signin_attempts(email,client_id,kind) values($1,$2,$3)
    on conflict(email) do update set attempts=signin_attempts.attempts+1,last_at=now(),client_id=excluded.client_id,kind=excluded.kind`,[email,clientId,kind]);
  if(kind!=='lead'||!clientId)return false;
  const claim=await pool.query(`update signin_attempts set alerted_at=now() where email=$1 and (alerted_at is null or alerted_at<now()-interval '24 hours') returning attempts`,[email]);
  if(!claim.rowCount)return false;
  try{
    const c=(await pool.query('select name,contact_name from clients where id=$1',[clientId])).rows[0];
    const who=c?.contact_name||c?.name||email,link=`${workHubUrl}/clients/${clientId}`;
    return await sendHubEmail({to:intakeNotificationEmail,subject:`${who} is trying to sign in — their room is not active yet`,html:hubEmailShell('A website lead is waiting at the door',
      `<p><strong>${emailEscape(who)}</strong> (${emailEscape(email)}) just asked for a sign-in code. Their room is not active, so they were told it is being set up and that you will email them.</p><p>Activating the room sends them the welcome email and lets them in.</p>${hubButton(link,'Open their room')}`)});
  }catch(e){await pool.query('update signin_attempts set alerted_at=null where email=$1',[email]).catch(()=>{});throw e}
}
app.post('/v1/auth/code', async (req, reply) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const domain = email.split('@')[1];
  if (!domain) return reply.code(400).send({ error: 'Valid email required' });
  const client = await clientForEmail(email);
  if (!client) {
    const lead=(await pool.query(`select id from clients where status='lead' and (lower(contact_email)=$1 or $1=any(allowed_emails)) limit 1`,[email])).rows[0];
    if(lead){noteSigninAttempt({email,clientId:lead.id,kind:'lead'}).catch(err=>app.log.warn({err:err.message},'sign-in attempt not recorded'));return reply.code(403).send({error:"We have your brief — your private project room is being set up. We'll email you the moment it's ready.",code:'LEAD_PENDING'})}
    if(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)&&email.length<=254&&throttle(`signinmiss:${req.ip}`,{limit:20,windowMs:60*60*1000}))noteSigninAttempt({email,clientId:null,kind:'unknown'}).catch(err=>app.log.warn({err:err.message},'sign-in attempt not recorded'));
    return reply.code(403).send({
      error: "We don't currently have any work from you. Start a project here",
      code: 'NO_CLIENT_WORK',
      action: { label: 'Start a project', url: startProjectUrl }
    });
  }
  // taken off the team: refused, even when the room's domain would let them in, until their address is put back on the room's list
  if(!(client.allowed_emails||[]).map(e=>String(e).toLowerCase()).includes(email)&&(await pool.query('select 1 from users where lower(email)=$1 and client_id=$2 and removed_at is not null',[email,client.id])).rowCount)return reply.code(403).send({error:`You were taken off the ${client.name} team. Ask a teammate to add you again.`,code:'REMOVED'});
  if(!throttle(`code:${email}`,CODE_ASK)||!throttle(`codeip:${req.ip}`,{limit:30,windowMs:60*60*1000}))return reply.code(429).send(tooManyCodes);
  const code = String(randomInt(100000, 1000000));
  await pool.query('insert into login_codes(email,code_hash,expires_at) values($1,$2,now()+interval \'10 minutes\')', [email, hash(code)]);
  await sendCode(email, code);
  return reply.code(202).send({ ok: true });
});

app.post('/v1/auth/verify', async (req, reply) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const code = cleanCode(typeof req.body?.code === 'string' || typeof req.body?.code === 'number' ? req.body.code : '');
  if(!throttle(`verifyip:${req.ip}`,{limit:60,windowMs:60*60*1000}))return reply.code(429).send(tooManyGuesses);
  const lock=throttles.get(`guess:${email}`);if(lock&&lock.count>CODE_GUESS.limit&&Date.now()-lock.startedAt<=CODE_GUESS.windowMs&&process.env.DEV_BYPASS_AUTH!=='true')return reply.code(429).send(tooManyGuesses);
  // One transaction: the code is only spent once the user row is written. If that write fails or waits out
  // (a lock held elsewhere), the rollback hands the code back instead of burning it on a request that never answered.
  const c = await pool.connect(); let user, client;
  try {
    await c.query('begin');
    const result = await c.query(
      `update login_codes set consumed_at=now() where id=(
        select id from login_codes where email=$1 and code_hash=$2 and consumed_at is null and expires_at>now()
        order by created_at desc limit 1) returning id`, [email, hash(code)]
    );
    if (!result.rowCount) {
      await c.query('rollback');
      // five wrong guesses in a window and every open code for this email is burned: a six-digit code cannot be brute-forced
      if (email && !throttle(`guess:${email}`, CODE_GUESS)) { await c.query('update login_codes set consumed_at=now() where email=$1 and consumed_at is null', [email]).catch(() => {}); return reply.code(429).send(tooManyGuesses); }
      return reply.code(401).send({ error: 'Invalid or expired code' });
    }
    throttles.delete(`guess:${email}`);
    client = await clientForEmail(email, c);
    if (!client) { await c.query('rollback'); return reply.code(403).send({ error: 'Client access is no longer active' }); }
    if (!(client.allowed_emails || []).map(e => String(e).toLowerCase()).includes(email) && (await c.query('select 1 from users where lower(email)=$1 and client_id=$2 and removed_at is not null', [email, client.id])).rowCount) { await c.query('rollback'); return reply.code(403).send({ error: `You were taken off the ${client.name} team. Ask a teammate to add you again.`, code: 'REMOVED' }); }
    const role = email.split('@')[1] === 'thefuturebasics.com' ? 'admin' : 'client';
    user = (await c.query(
      `insert into users(client_id,email,role,email_verified_at,last_sign_in_at) values($1,$2,$3,now(),now()) on conflict(email)
       do update set client_id=excluded.client_id,role=excluded.role,email_verified_at=coalesce(users.email_verified_at,now()),last_sign_in_at=now(),removed_at=null returning *`, [client.id, email, role]
    )).rows[0];
    await c.query('commit');
  } catch (e) { await c.query('rollback').catch(() => {}); throw e; } finally { c.release(); }
  forgetUser(user.id); // a teammate let back in is not held to a cached removal
  const token = await new SignJWT({ sub: user.id, clientId: client.id, client: client.slug, role: user.role, email })
    .setProtectedHeader({ alg: 'HS256' }).setIssuer('future-basics-client-hub').setIssuedAt().setExpirationTime('7d').sign(secret);
  return { token, user: { id: user.id, email, role: user.role }, client: { id: client.id, slug: client.slug, name: client.name } };
});
app.get('/v1/auth/google/start', async (_req, reply) => {
  if (!googleSsoEnabled) return reply.code(503).send({ error: 'Google Workspace sign-in is not configured yet' });
  const state = await new SignJWT({ nonce: randomBytes(16).toString('hex') })
    .setProtectedHeader({ alg: 'HS256' }).setIssuer('future-basics-google-oauth-state')
    .setAudience(googleClientId).setIssuedAt().setExpirationTime('10m').sign(secret);
  const params = new URLSearchParams({
    client_id: googleClientId,
    redirect_uri: googleRedirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    state,
    hd: 'thefuturebasics.com',
    prompt: 'select_account'
  });
  return reply.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params}`);
});
app.get('/v1/auth/google/callback', async (req, reply) => {
  const fail = message => reply.redirect(`${workHubUrl}/admin?sso-error=${encodeURIComponent(message)}`);
  try {
    if (req.query?.error) return fail('Google sign-in was cancelled');
    const code = String(req.query?.code || '');
    const state = String(req.query?.state || '');
    if (!googleSsoEnabled || !code || !state) return fail('Google sign-in could not be completed');
    await jwtVerify(state, secret, { issuer: 'future-basics-google-oauth-state', audience: googleClientId });
    const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ code, client_id: googleClientId, client_secret: googleClientSecret, redirect_uri: googleRedirectUri, grant_type: 'authorization_code' })
    });
    const googleTokens = await tokenResponse.json();
    if (!tokenResponse.ok || !googleTokens.id_token) throw new Error('Google token exchange failed');
    const { payload } = await jwtVerify(googleTokens.id_token, googleJwks, {
      issuer: ['https://accounts.google.com', 'accounts.google.com'],
      audience: googleClientId
    });
    const email = String(payload.email || '').trim().toLowerCase();
    if (payload.email_verified !== true || payload.hd !== 'thefuturebasics.com' || !email.endsWith('@thefuturebasics.com')) {
      return fail('Use a verified Future Basics Google Workspace account');
    }
    const client = (await pool.query("select * from clients where slug='future-basics' and status='active'")).rows[0];
    if (!client) return fail('Future Basics staff access is not active');
    const user = (await pool.query(
      `insert into users(client_id,email,role,last_sign_in_at) values($1,$2,'admin',now()) on conflict(email)
       do update set client_id=excluded.client_id,role='admin',last_sign_in_at=now() returning *`, [client.id, email]
    )).rows[0];
    const token = await new SignJWT({ sub: user.id, clientId: client.id, client: client.slug, role: 'admin', email })
      .setProtectedHeader({ alg: 'HS256' }).setIssuer('future-basics-client-hub').setIssuedAt().setExpirationTime('7d').sign(secret);
    return reply.redirect(`${workHubUrl}/admin#google-session=${encodeURIComponent(token)}`); // the sign-in page keeps it; the work home is not where the console token is picked up
  } catch (error) {
    app.log.warn({ error }, 'Google Workspace sign-in failed');
    return fail('Google sign-in could not be completed');
  }
});
app.post('/v1/dev/session',async(req,reply)=>{
  if(process.env.DEV_BYPASS_AUTH!=='true')return reply.code(404).send({error:'Not found'});
  const admin=req.body?.mode==='admin',slug=admin?'future-basics':'ouster';
  const client=(await pool.query('select * from clients where slug=$1',[slug])).rows[0];
  const email=admin?'preview@thefuturebasics.com':'preview@ouster.com',role=admin?'admin':'client';
  const user=(await pool.query(`insert into users(client_id,email,role)values($1,$2,$3)on conflict(email)
    do update set client_id=excluded.client_id,role=excluded.role returning *`,[client.id,email,role])).rows[0];
  const token=await new SignJWT({sub:user.id,clientId:client.id,client:client.slug,role,email})
    .setProtectedHeader({alg:'HS256'}).setIssuer('future-basics-client-hub').setIssuedAt().setExpirationTime('7d').sign(secret);
  return {token,developmentBypass:true};
});
app.post('/v1/preview/session/exchange',async(req,reply)=>{
  const code=String(req.body?.code||'');if(!code)return reply.code(400).send({error:'Preview code required'});
  const row=(await pool.query(`update preview_sessions ps set consumed_at=now() from clients c
    where ps.code_hash=$1 and ps.client_id=c.id and ps.consumed_at is null and ps.expires_at>now()
    returning ps.admin_user_id,ps.client_id,c.slug client_slug,c.name client_name`,[hash(code)])).rows[0];
  if(!row)return reply.code(401).send({error:'Preview link is invalid, expired, or already used'});
  const token=await new SignJWT({sub:row.admin_user_id,clientId:row.client_id,client:row.client_slug,role:'client',preview:true})
    .setProtectedHeader({alg:'HS256'}).setIssuer('future-basics-client-hub').setIssuedAt().setExpirationTime('15m').sign(secret);
  return {token,preview:true,readOnly:true,client:{id:row.client_id,slug:row.client_slug,name:row.client_name}};
});

const sendAdmin = (_req, reply) => reply.header('cache-control',PAGE_CC).type('text/html').send(readFileSync(new URL('./admin.html',import.meta.url),'utf8'));
const sendWorkHome = (_req, reply) => reply.header('cache-control',PAGE_CC).type('text/html').send(readFileSync(new URL('./work-home.html',import.meta.url),'utf8'));
const sendClientHub = (_req, reply) => reply.header('cache-control',PAGE_CC).type('text/html').send(readFileSync(new URL('./client.html',import.meta.url),'utf8'));
app.get('/', async (req, reply) => {
  const host = String(req.headers.host || '').split(':')[0].toLowerCase();
  if (host.startsWith('builds.')) return sendBuilds(req, reply);
  return host === 'work.thefuturebasics.com' ? sendWorkHome(req, reply) : sendClientHub(req, reply);
});
// The builds showcase: the technical builds Future Basics shows to clients and prospects, behind a sign-in (see builds.js). Viewers at builds., staff manage it at /builds/admin.
const sendBuilds = (_req, reply) => reply.header('cache-control', PAGE_CC).type('text/html').send(readFileSync(new URL('./builds.html', import.meta.url), 'utf8'));
app.get('/builds', sendBuilds);
// the work console's left-hand navigation, shared by the staff pages (it draws itself; see console-nav.js)
app.get('/console-nav.js', (_req, reply) => reply.header('cache-control', 'no-cache').type('application/javascript').send(readFileSync(new URL('./console-nav.js', import.meta.url), 'utf8')));
app.get('/sales', (_req, reply) => reply.header('cache-control', PAGE_CC).type('text/html').send(readFileSync(new URL('./sales.html', import.meta.url), 'utf8')));
registerSalesRoutes(app, { pool, authenticate, adminOnly, log: app.log });
const salesEmail = registerSalesEmailRoutes(app, { pool, authenticate, adminOnly, secret, getSetting, setSetting, sendHubEmail, hubEmailShell, emailEscape, notifyTo: intakeNotificationEmail, publicUrl: clientHubUrl, hubUrl: clientHubUrl, workUrl: workHubUrl, log: app.log, fetchImpl: (url, opts) => trackedFetch('resend', url, opts) });
registerOnboardingRoutes(app, { pool, authenticate, adminOnly, notifyStaff, emailEscape, hubButton, workUrl: workHubUrl, log: app.log });
registerSalesAutomationRoutes(app, { pool, authenticate, adminOnly, setSetting, sendToContact: salesEmail.sendToContact, checkContact: salesEmail.checkContact, log: app.log });
app.get('/builds/admin', (_req, reply) => reply.header('cache-control', PAGE_CC).type('text/html').send(readFileSync(new URL('./builds-admin.html', import.meta.url), 'utf8')));
const buildsApi = registerBuildRoutes(app, { pool, authenticate, adminOnly, secret, SignJWT, jwtVerify, hash, throttle, CODE_ASK, CODE_GUESS, tooManyCodes, tooManyGuesses, cleanCode, randomInt, sendHubEmail, hubEmailShell, hubButton, emailEscape, clientForEmail, log: app.log, fetchImpl: (url, opts) => trackedFetch('github', url, opts) });
registerChatRoutes(app, { pool, authenticate, adminOnly, throttle, hash, getSetting, setSetting, sendHubEmail, hubEmailShell, emailEscape, notifyTo: intakeNotificationEmail, workUrl: workHubUrl, builds: buildsApi, aiEnabled, log: app.log });
registerPressRoutes(app, { pool, authenticate, adminOnly, getSetting, setSetting, sendToContact: salesEmail.sendToContact, previewFor: salesEmail.previewFor, aiEnabled, log: app.log });
registerSalesOpportunityRoutes(app, { pool, authenticate, adminOnly });
// PROTOTYPE_TEST_ORIGIN is only set by the journeys: every site is then read from that stand-in server instead of the internet
const protos=registerProtoRoutes(app, { pool, authenticate, adminOnly, throttle, env: process.env, log: app.log, publicUrl: process.env.BUILDS_PUBLIC_URL || 'https://builds.thefuturebasics.com',
  crawlOpts: process.env.PROTOTYPE_TEST_ORIGIN ? { lookup: async () => [{ address: '93.184.216.34' }], fetchImpl: (u, o) => { const x = new URL(u); return fetch(process.env.PROTOTYPE_TEST_ORIGIN + x.pathname + x.search, { ...o, headers: { ...(o && o.headers), 'x-original-host': x.hostname } }); } } : {},
  edit: process.env.PROTOTYPE_TEST_EDIT ? stubEdit : undefined });
registerIntelRoutes(app, { pool, authenticate, adminOnly, getSetting, setSetting, throttle, log: app.log });
registerIntelRoomRoutes(app, { pool, authenticate, adminOnly, getSetting, log: app.log });
// The Design Lab (the Lab module on Team access). Under the journeys its shop reads go to the same stand-in server as the prototypes, with no pause between requests.
const labArt=createArtService(pool,{log:app.log}); // the graphics the image model draws for the Lab, one at a time
// Self-serve: a client's room buys Design Lab access (fixed fee, a handful of AI generations included, the rest metered). Staff pass the gate as before;
// a client passes while their access is live, and from then on every Lab query is scoped to their own plans, concepts, graphics and fonts (src/lab-access.js).
// With LAB_PLANS=on the Lab is sold as monthly plans with credits instead (src/lab-plans.js, paid through Stripe); a period already bought runs to its end.
const labPlans=createLabPlans({ pool, log: app.log, stripe: createStripe({ log: app.log }), hubUrl: clientHubUrl, recordPayment: p => recordPayment(pool, { ...p, currency: 'USD', orderName: '', source: 'lab' }), onPaid: clientId => unlockWaitingPacks(clientId) });
const labAccess=createLabAccess({ pool, log: app.log, clientHubUrl, plans: labPlans,
  shopify: { configured: shopifyConfigured, graphql: shopifyGraphql, DRAFT_ORDER_CREATE, requireNoUserErrors, pollDraftOrderPaid: id => pollDraftOrderPaid(id) },
  recordPayment: p => recordPayment(pool, { ...p, currency: 'USD', orderName: '', source: 'lab' }),
  onActivate: clientId => unlockWaitingPacks(clientId), notifyClient: (clientId, m) => notifyClientContact(clientId, m) });
// a Lab AI generation that ends in a server-side failure (the image model errored, timed out, or the server failed after the charge)
// is not counted: the charge is given back once the response has gone (src/lab-access.js refund)
app.addHook('onResponse',async(req,reply)=>{if(req.labCharges?.length&&reply.statusCode>=500)await labAccess.refund(req).catch(err=>app.log.warn({err:err.message},'design lab charge not given back'))});
const labGate=labAccess.gate, labDeps={ authenticate, adminOnly: labGate, staffOnly: adminOnly, lab: labAccess };
// the Lab's pages, engines and drawings only for the people the Lab is open to; robots.txt and noindex for everything but the public pages (src/guard.js)
registerGuard(app, { secret, authenticate, labGate, stillValid: sessionStillValid });
registerLabArtRoutes(app, { pool, ...labDeps, art: labArt });
const lab=registerLabRoutes(app, { pool, ...labDeps, getSetting, setSetting, log: app.log, art: labArt,
  ...(process.env.PROTOTYPE_TEST_ORIGIN ? { delayMs: 0, crawlOpts: { lookup: async () => [{ address: '93.184.216.34' }], fetchImpl: (u, o) => { const x = new URL(u); return fetch(process.env.PROTOTYPE_TEST_ORIGIN + x.pathname + x.search, { ...o, headers: { ...(o && o.headers), 'x-original-host': x.hostname } }); } } } : {}) });
// A room's own sales for line planning: an uploaded export, or the orders of its connected Shopify store (Future Basics' own store for our room).
registerLabSalesRoutes(app, { pool, ...labDeps, liveStores: id => liveStores(id), storeExec: s => storeExec(s), log: app.log,
  ownStore: shopifyConfigured() ? { shop: process.env.SHOPIFY_STORE_DOMAIN || 'the Future Basics store', exec: (q, v) => shopifyGraphql(q, v) } : null });
// What a room tells the planner itself: its calendar of pop-ups, events, drops and wholesale dates, and what customers asked for and could not get.
registerLabSignalRoutes(app, { pool, ...labDeps });
// Demand from public sources: a market read by the assistant (each signal with the page it came from) and Google Trends exports.
registerLabMarketRoutes(app, { pool, ...labDeps, log: app.log });
// Concepts: an approved one becomes a product in the Future Basics room, with its tech pack drafted from the concept (createClientProduct, shared with the console).
const learnLabTaste = () => learnTaste({ pool, getSetting, setSetting });
// a tech pack a client makes from their own Lab concept is their draft to finish in the hub's editor, not one waiting on Future Basics to publish
async function claimClientPack(productId,clientId,userId){
  const p=(await pool.query('select * from products where id=$1 and client_id=$2',[productId,clientId])).rows[0];if(!p)return;
  const up=await pool.query(`update tech_packs set initiated_by='client',created_by=coalesce(created_by,$3),source='lab',billing=coalesce(billing,'admin') where product_id=$1 and client_id=$2 and published_at is null returning id`,[productId,clientId,userId||null]);
  if(up.rowCount)return;
  await pool.query(`insert into tech_packs(product_id,client_id,status,data,created_by,initiated_by,source,billing) values($1,$2,'draft',$3,$4,'client','lab','admin') on conflict(product_id) do nothing`,[productId,clientId,normalizeTechPack(seedTechPack({product:p})),userId||null]);
}
const labConcepts = registerLabConceptRoutes(app, { pool, ...labDeps, claimClientPack, getSetting, learn: learnLabTaste, log: app.log, art: labArt, createProduct: args => createClientProduct(args), attachArtwork: (productId, items) => attachLabArtwork(productId, items), sendFlats: (id, productId) => labFlats.sendToPack(id, productId), flatThumb: id => labFlats.thumbSoonById(id), flatsCheck: id => labFlats.startCheck(id) });
registerLabViewRoutes(app, { pool, ...labDeps, log: app.log, flatPictures: id => labFlats.flatPictures(id) }); // labFlats is set up below; asked only on a request
registerLabShoeDrawRoutes(app, { pool, ...labDeps, log: app.log, packStale: id => labFlats.packStale(id) }); // a drawing that finishes off the request still reaches the pack
registerLabCatalogRoutes(app, { pool, ...labDeps, flatThumb: id => labFlats.thumbSoonById(id) }); // the supplier catalogue as products to start from; no price leaves it
registerLabStudioRoutes(app, { pool, ...labDeps, pictureToPack: (productId, jpeg, name) => studioPictureToPack(productId, jpeg, name), notifyStaff: ({ subject, html }) => sendHubEmail({ to: intakeNotificationEmail, subject, html }) }); // a picture used in the Studio on a product's concept becomes that product's first rendering
// their starting techniques and materials are put in once the tables are migrated (seeding while the migration alters them deadlocked)
let migratedNow; const migrated = new Promise(r => { migratedNow = r; });
registerLabLibraryRoutes(app, { pool, ...labDeps, art: labArt, log: app.log, ready: migrated });
// a graphic's kept embroidery, and sending it (artwork, sew-out, stitch files) into a client's room: the files land in the room's All files
registerLabEmbRoutes(app, { pool, ...labDeps, roomFile: f => addRoomFileFromBuffer(f), notifyClient: (clientId, m) => notifyClientContact(clientId, m), hubUrl: clientHubUrl });
// image models side by side (/lab/images/trial): a new model tried beside the one in use, and the switch
registerLabImageTrialRoutes(app, { pool, ...labDeps, log: app.log, ready: migrated });
registerLabMaterialsRoutes(app, { pool, ...labDeps, log: app.log, ready: migrated, packStale: id => labFlats.packStale(id) }); // a library material edited changes every piece that uses it
registerLabShareRoutes(app, { pool, ...labDeps, log: app.log, notifyStaff, sheetSvg: id => labFlats.sheetSvg(id) });
registerLabTryonRoutes(app, { pool, ...labDeps, log: app.log });
registerLabRangeRoutes(app, { pool, ...labDeps, getSetting, setSetting, editConcept: (...a) => labConcepts.editConcept(...a), notifyStaff, log: app.log });
const labPattern = registerLabPatternRoutes(app, { pool, ...labDeps, log: app.log });
const labAssembly = registerLabAssemblyRoutes(app, { pool, ...labDeps, log: app.log, applyHandoff: (productId, h) => applyLabHandoff(productId, h), packChanges: async productId => { const t=(await pool.query('select data,published_data from tech_packs where product_id=$1 order by created_at desc limit 1',[productId])).rows[0]; return t?.published_data?packDiff(normalizeTechPack(t.published_data),normalizeTechPack(t.data)):null; } }); // hard goods and electronics: parts, tooling, the board (src/lab-assembly.js)
const labFlats = registerLabFlatsRoutes(app, { pool, ...labDeps, log: app.log,
  extraFiles: async id => { const b = await labPattern.productionFiles(id).catch(e => ({ files: [], notes: [`The pattern could not be made (${String(e.message).slice(0, 120)})`] })), g = await labAssembly.productionFiles(id).catch(() => ({ files: [], notes: [] })); return { files: [...b.files, ...g.files], notes: [...b.notes, ...g.notes] }; }, // a piece's downloads take its pattern and engineering files too
  engineering: id => labAssembly.handoff(id), // a piece with engineering takes it to the pack with the rest (src/lab-pack-sync.js keeps the pack up after every save)
  attachArtwork: (productId, items) => attachLabArtwork(productId, items), applyHandoff: (productId, h, o) => applyLabHandoff(productId, h, o), packChanges: async productId => { const t=(await pool.query('select data,published_data from tech_packs where product_id=$1 order by created_at desc limit 1',[productId])).rows[0]; return t?.published_data?packDiff(normalizeTechPack(t.published_data),normalizeTechPack(t.data)).filter(c=>!/ picture$/.test(c.label)&&!(c.section==='Artwork'&&/^(Spec sheet|Technical flat)/.test(c.label))):null; } /* the flats are drawn again each time they are sent: a new picture alone is no change, and a changed drawing always changes its measurements, construction lines or colours too */ });
registerLabTripRoutes(app, { pool, authenticate, adminOnly }); // staff only (not a client with Lab access): the flats and the picture in real use: what is lost between them, and a real miss as a test case (src/lab-trip-routes.js)
registerLabClientRoutes(app, { pool, authenticate, adminOnly, log: app.log, sheetSvg: id => labFlats.sheetSvg(id), notifyStaff, notifyClientContact, hubUrl: () => clientHubUrl, learn: learnLabTaste });
registerRoomTeamRoutes(app, { pool, authenticate, clientHubUrl, sendHubEmail, hubEmailShell, emailEscape, replyTo: intakeNotificationEmail, forgetUser, log: app.log });
registerSampleFormRoutes(app, { pool, authenticate, normalizeTechPack, notifyStaff, emailEscape, hubButton, workHubUrl, log: app.log });
// the Design Lab connector (src/mcp-routes.js): a room's own AI tool designs through the same routes and gate as the pages, on an AI access key
registerMcpRoutes(app, { pool, secret, authenticate, hubUrl: () => clientHubUrl, log: app.log });
// live nudges for open pages (src/live.js): team chat hears a new message at once
const live = createLive({ pool, log: app.log });
app.addHook('onClose', async () => { await live.close(); });
registerTeamChatRoutes(app, { pool, authenticate, notifyStaff, sendHubEmail, hubEmailShell, emailEscape, clientHubUrl, workHubUrl, live, log: app.log });
registerWorkspaceRoutes(app, { pool, authenticate, sendHubEmail, hubEmailShell, emailEscape, clientHubUrl, log: app.log });
registerRoomSitesRoutes(app, { pool, authenticate, adminOnly, notifyStaff, sendHubEmail, hubEmailShell, emailEscape, clientHubUrl, workHubUrl, log: app.log });
const productSheet = registerProductSheetRoutes(app, { pool, authenticate, adminOnly, hasRenderingSql: HAS_RENDERING_SQL, renderingUrl });
const orderQuoteDeals=registerOrderQuoteRoutes(app, { signatures: { inkFromDrawing: (...a) => signatures.inkFromDrawing(...a) }, pool, authenticate, adminOnly, sendHubEmail, hubEmailShell, emailEscape, notifyRoomStaff, clientHubUrl, workHubUrl, shopifyReady: shopifyConfigured, log: app.log, hasRenderingSql: HAS_RENDERING_SQL, renderingUrl,
  // an accepted quote draws up its agreement, and the payment link comes from that (contracts-routes.js fromAcceptedQuote; registered below)
  contractFromQuote: (q, o) => contracts.fromAcceptedQuote(q, o), quoteMakesAgreement: async () => (await getSetting('contractSettings').catch(() => null))?.quoteContract !== false });
registerLabSelfServeRoutes(app, { pool, authenticate, adminOnly, lab: labAccess, clientHubUrl, workHubUrl, notifyStaff, notifyClientContact, sendHubEmail, hubEmailShell, replyTo: intakeNotificationEmail, forgetUser, clientForEmail, log: app.log });
const money=registerMoneyRoutes(app, { pool, authenticate, adminOnly, getSetting, setSetting, tokenSeal: sealer(process.env), stateSecret: process.env.JWT_SECRET || 'dev', workUrl: workHubUrl, publicUrl: clientHubUrl, log: app.log,
  // product development is paid through a Shopify checkout (a draft order for the amount due), see money-routes.js
  shopifyInvoiceLink: async ({ title, amountCents, currency, email, note, number }) => {
    if (!shopifyConfigured()) throw new Error('Shopify is not connected: product development is paid through a Shopify link');
    const input = { lineItems: [{ title, quantity: 1, requiresShipping: false, taxable: false, originalUnitPriceWithCurrency: { amount: (Number(amountCents) / 100).toFixed(2), currencyCode: currency || 'USD' } }], email: email || undefined, note, tags: ['future-basics-money', `invoice-${String(number).replace(/[^A-Za-z0-9_-]/g, '-')}`], visibleToCustomer: true };
    const draft = requireNoUserErrors((await shopifyGraphql(DRAFT_ORDER_CREATE, { input })).draftOrderCreate).draftOrder;
    return { url: draft.invoiceUrl, draftId: draft.id, name: draft.name };
  },
  // Shopify Payments payouts (needs the app's read_shopify_payments_payouts scope; a store without Shopify Payments has no account to read)
  shopifyReady: shopifyConfigured,
  sendHubEmail, hubEmailShell, emailEscape, hubButton, // the receipt, emailed with its PDF once an invoice is paid; an invoice sent to the client with its Pay now button
  shopifyPayouts: async ({ after } = {}) => {
    if (!shopifyConfigured()) return null;
    const acct = (await shopifyGraphql(PAYOUTS_QUERY, { after: after || null })).shopifyPaymentsAccount;
    return acct ? { nodes: acct.payouts.nodes, pageInfo: acct.payouts.pageInfo } : { noAccount: true, nodes: [] };
  },
  shopifyDraftStatus: async id => {
    if (!shopifyConfigured()) return null;
    const d = (await shopifyGraphql(DRAFT_ORDER_STATUS, { id })).draftOrder; if (!d) return null;
    // paid is the order being PAID: a draft made into an order with the money still owing is not paid yet (with no order to read, a completed draft counts)
    const o = d.order, paid = draftOrderPaid(d);
    return { paid, amountCents: Math.round(Number((o || d).totalPriceSet?.shopMoney?.amount || 0) * 100), paidAt: o?.processedAt || d.updatedAt, orderName: o?.name || d.name };
  } });
// Contracts for digital work: built from a deal, signed from a private link (see contracts-routes.js, docs/contracts.md)
const signatures=registerSignatureRoutes(app,{pool,authenticate,adminOnly,log:app.log});
const contracts=registerContractRoutes(app, { signatures, pool, authenticate, adminOnly, getSetting, setSetting, money, env: process.env, sendHubEmail, hubEmailShell, hubButton, emailEscape, notifyStaff, secret: process.env.JWT_SECRET || 'dev', publicUrl: clientHubUrl, workUrl: workHubUrl, throttle, log: app.log });
app.get('/contracts', (_req, reply) => reply.header('cache-control', PAGE_CC).type('text/html').send(readFileSync(new URL('./contracts.html', import.meta.url), 'utf8')));
// City Circuit: the racing game the shop's /pages/race loads from here, with its wins and its Shopify discount codes (docs/race.md)
registerRaceRoutes(app, { pool, shopifyGraphql, shopifyReady: shopifyConfigured, sendHubEmail, hubEmailShell, emailEscape, throttle, env: process.env, log: app.log, secret: process.env.JWT_SECRET || 'dev' });
// The signing page may load Stripe.js and its frames (the Payment Element, Apple Pay and Google Pay, and the bank sign-in) when STRIPE_PUBLISHABLE_KEY is set.
const STRIPE_JS=()=>/^pk_(test|live)_/.test(String(process.env.STRIPE_PUBLISHABLE_KEY||'').trim());
app.get('/sign/:token', (_req, reply) => reply.header('cache-control', 'no-store, max-age=0').header('referrer-policy', 'no-referrer').header('content-security-policy', `upgrade-insecure-requests; default-src 'self'; script-src 'self' 'unsafe-inline'${STRIPE_JS() ? ' https://js.stripe.com https://*.js.stripe.com' : ''}; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob: https:; connect-src 'self'${qbConfigOf(process.env).payments ? ' ' + qbConfigOf(process.env).paymentsOrigin : ''}${STRIPE_JS() ? ' https://api.stripe.com https://*.stripe.com' : ''}${STRIPE_JS() ? "; frame-src https://js.stripe.com https://*.js.stripe.com https://hooks.stripe.com https://*.stripe.com" : ''}; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`).header('permissions-policy', `camera=(), microphone=(), geolocation=()${STRIPE_JS() ? ', payment=(self "https://js.stripe.com" "https://*.js.stripe.com")' : ''}`).type('text/html').send(readFileSync(new URL('./sign.html', import.meta.url), 'utf8')));
app.get('/money', (_req, reply) => reply.header('cache-control',PAGE_CC).type('text/html').send(readFileSync(new URL('./money.html', import.meta.url), 'utf8')));
app.get('/factories', (_req, reply) => reply.header('cache-control',PAGE_CC).type('text/html').send(readFileSync(new URL('./factories.html', import.meta.url), 'utf8')));
app.get('/prototypes', (_req, reply) => reply.header('cache-control',PAGE_CC).type('text/html').send(readFileSync(new URL('./prototypes.html', import.meta.url), 'utf8')));
app.get('/intel', (_req, reply) => reply.header('cache-control',PAGE_CC).type('text/html').send(readFileSync(new URL('./intel.html', import.meta.url), 'utf8')));
app.get('/home', sendWorkHome); // the work console's home: leads, prototypes, projects in flight (the old home is /admin: clients and production)
// Brand and assets: the wordmark, icons, colours, fonts and a guide, to use and download. Open to every signed-in staff member.
app.get('/lab', (_req, reply) => reply.header('cache-control', PAGE_CC).type('text/html').send(readFileSync(new URL('./lab.html', import.meta.url), 'utf8')));
// the studio may be framed by itself: the flats panel opens it as the graphic studio in a window over the piece (frame-ancestors 'self', the rest as everywhere)
// The scripts the Studio loads, and the file each comes from: the page names each as /lab/….js?v=<a hash of the file>, so a change to a file is a
// new address (fetched once) and an unchanged one is taken from the browser's cache (see the onSend hook above)
// the Studio's own script: five source files served joined, in order, as /lab/studio-main.js (below)
const STUDIO_PARTS = ['core', 'layers', 'io', 'open', 'workspace'].map(p => `./lab-studio-${p}.js`);
const STUDIO_SCRIPTS = { '/lab/finish.js': './lab-finish.js', '/lab/nav.js': './lab-nav.js', '/lab/lab-fonts.js': './lab-fonts.js', '/lab/lab-gl.js': './lab-gl.js', '/lab/lab-encode.js': './lab-encode.js', '/lab/lab-downloads.js': './lab-downloads.js',
  '/lab/studio-main.js': STUDIO_PARTS,
  '/lab/studio-pro.js': './lab-studio-pro.js', '/lab/vendor/polygon-clipping.js': './vendor/polygon-clipping.min.js', '/lab/studio-vec.js': './lab-studio-vec.js', '/lab/studio-ill.js': './lab-studio-ill.js', '/lab/studio-tools.js': './lab-studio-tools.js',
  '/lab/studio-emb.js': './lab-studio-emb.js', '/lab/studio-board.js': './lab-studio-board.js', '/lab/studio-gen.js': './lab-studio-gen.js', '/lab/studio-outline.js': './lab-studio-outline.js', '/lab/studio-type.js': './lab-studio-type.js', '/lab/studio-fx.js': './lab-studio-fx.js' };
const scriptHashes = new Map();
const fileHash = f => { try { const fs = [].concat(f), key = fs.join('+'), k = fs.map(x => { const st = statSync(new URL(x, import.meta.url)); return `${x}|${st.mtimeMs}|${st.size}`; }).join(';'), h = scriptHashes.get(key); if (h?.k === k) return h.v; const hs = createHash('sha1'); for (const x of fs) hs.update(readFileSync(new URL(x, import.meta.url))); const v = hs.digest('hex').slice(0, 12); scriptHashes.set(key, { k, v }); return v; } catch { return ''; } };
const versionScripts = html => html.replace(/(<script[^>]*\ssrc=")(\/lab\/[^"?]+\.js)(")/g, (all, a, u, b) => { const f = STUDIO_SCRIPTS[u], v = f && fileHash(f); return v ? `${a}${u}?v=${v}${b}` : all; });
app.get('/lab/studio', (_req, reply) => reply.header('cache-control', PAGE_CC).header('content-security-policy', "upgrade-insecure-requests; default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob: https:; connect-src 'self' https://thefuturebasics.com; frame-ancestors 'self'; base-uri 'self'; form-action 'self'").type('text/html').send(versionScripts(readFileSync(new URL('./lab-studio.html', import.meta.url), 'utf8'))));
app.get('/lab/library', (_req, reply) => reply.header('cache-control', PAGE_CC).type('text/html').send(readFileSync(new URL('./lab-library.html', import.meta.url), 'utf8')));
app.get('/lab/share/:token', (_req, reply) => reply.header('cache-control', 'no-store, max-age=0').header('referrer-policy', 'no-referrer').type('text/html').send(readFileSync(new URL('./lab-share.html', import.meta.url), 'utf8')));
app.get('/lab/poll/:token', (_req, reply) => reply.header('cache-control', 'no-store, max-age=0').header('referrer-policy', 'no-referrer').type('text/html').send(readFileSync(new URL('./lab-poll.html', import.meta.url), 'utf8')));
app.get('/lab/sketches', (_req, reply) => reply.header('cache-control', PAGE_CC).type('text/html').send(readFileSync(new URL('./lab-sketches.html', import.meta.url), 'utf8')));
app.get('/lab/create', (_req, reply) => reply.header('cache-control', PAGE_CC).type('text/html').send(readFileSync(new URL('./lab-create.html', import.meta.url), 'utf8')));
app.get('/lab/lab-words.js', (_req, reply) => reply.header('cache-control', 'no-cache').type('application/javascript; charset=utf-8').send(readFileSync(new URL('./lab-words.js', import.meta.url), 'utf8')));
app.get('/lab/recipe', (_req, reply) => reply.header('cache-control', PAGE_CC).type('text/html').send(readFileSync(new URL('./lab-recipe.html', import.meta.url), 'utf8')));
app.get('/lab/nav.js', (_req, reply) => reply.header('cache-control', 'no-cache').type('application/javascript; charset=utf-8').send(readFileSync(new URL('./lab-nav.js', import.meta.url), 'utf8')));
// The Studio's own script: five source files (src/lab-studio-core.js … lab-studio-workspace.js) served joined, in order, as one script, so
// the page runs it exactly as one (a frame or a timer can never fire between two parts and find a name the next part has not declared yet)
const studioMain = () => STUDIO_PARTS.map(f => readFileSync(new URL(f, import.meta.url), 'utf8')).join('\n');
app.get('/lab/studio-main.js', (_req, reply) => reply.header('cache-control', 'no-cache').type('application/javascript; charset=utf-8').send(studioMain()));
app.get('/lab/studio-pro.js', (_req, reply) => reply.header('cache-control', 'no-cache').type('application/javascript; charset=utf-8').send(readFileSync(new URL('./lab-studio-pro.js', import.meta.url), 'utf8')));
app.get('/lab/studio-ill.js', (_req, reply) => reply.header('cache-control', 'no-cache').type('application/javascript; charset=utf-8').send(readFileSync(new URL('./lab-studio-ill.js', import.meta.url), 'utf8')));
app.get('/lab/studio-tools.js', (_req, reply) => reply.header('cache-control', 'no-cache').type('application/javascript; charset=utf-8').send(readFileSync(new URL('./lab-studio-tools.js', import.meta.url), 'utf8')));
app.get('/lab/studio-palette.js', (_req, reply) => reply.header('cache-control', 'no-cache').type('application/javascript; charset=utf-8').send(readFileSync(new URL('./lab-studio-palette.js', import.meta.url), 'utf8')));
app.get('/lab/lab-gl.js', (_req, reply) => reply.header('cache-control', 'no-cache').type('application/javascript; charset=utf-8').send(readFileSync(new URL('./lab-gl.js', import.meta.url), 'utf8')));
// pictures encoded off the page's thread for the Studio and the flats: the page side, and the worker it starts
app.get('/lab/lab-downloads.js', (_req, reply) => reply.header('cache-control', 'no-cache').type('application/javascript; charset=utf-8').send(readFileSync(new URL('./lab-downloads.js', import.meta.url), 'utf8'))); // a piece's Download panel, on every Lab page that shows a piece
app.get('/lab/lab-encode.js', (_req, reply) => reply.header('cache-control', 'no-cache').type('application/javascript; charset=utf-8').send(readFileSync(new URL('./lab-encode.js', import.meta.url), 'utf8')));
app.get('/lab/lab-panels-worker.js', (_req, reply) => reply.header('cache-control', 'no-cache').type('application/javascript; charset=utf-8').send(readFileSync(new URL('./lab-panels-worker.js', import.meta.url), 'utf8')));
app.get('/lab/lab-encode-worker.js', (_req, reply) => reply.header('cache-control', 'no-cache').type('application/javascript; charset=utf-8').send(readFileSync(new URL('./lab-encode-worker.js', import.meta.url), 'utf8')));
app.get('/lab/studio-vec.js', (_req, reply) => reply.header('cache-control', 'no-cache').type('application/javascript; charset=utf-8').send(readFileSync(new URL('./lab-studio-vec.js', import.meta.url), 'utf8')));
app.get('/lab/studio-gen.js', (_req, reply) => reply.header('cache-control', 'no-cache').type('application/javascript; charset=utf-8').send(readFileSync(new URL('./lab-studio-gen.js', import.meta.url), 'utf8')));
app.get('/lab/studio-outline.js', (_req, reply) => reply.header('cache-control', 'no-cache').type('application/javascript; charset=utf-8').send(readFileSync(new URL('./lab-studio-outline.js', import.meta.url), 'utf8')));
app.get('/lab/studio-type.js', (_req, reply) => reply.header('cache-control', 'no-cache').type('application/javascript; charset=utf-8').send(readFileSync(new URL('./lab-studio-type.js', import.meta.url), 'utf8')));
app.get('/lab/studio-fx.js', (_req, reply) => reply.header('cache-control', 'no-cache').type('application/javascript; charset=utf-8').send(readFileSync(new URL('./lab-studio-fx.js', import.meta.url), 'utf8')));
app.get('/lab/studio-emb.js', (_req, reply) => reply.header('cache-control', 'no-cache').type('application/javascript; charset=utf-8').send(readFileSync(new URL('./lab-studio-emb.js', import.meta.url), 'utf8')));
app.get('/lab/studio-board.js', (_req, reply) => reply.header('cache-control', 'no-cache').type('application/javascript; charset=utf-8').send(readFileSync(new URL('./lab-studio-board.js', import.meta.url), 'utf8')));
app.get('/lab/vendor/polygon-clipping.js', (_req, reply) => reply.header('cache-control', 'public, max-age=86400').type('application/javascript; charset=utf-8').send(readFileSync(new URL('./vendor/polygon-clipping.min.js', import.meta.url), 'utf8')));
app.get('/lab/materials', (_req, reply) => reply.header('cache-control', PAGE_CC).type('text/html').send(readFileSync(new URL('./lab-materials.html', import.meta.url), 'utf8')));
app.get('/lab/lab-tags.js', (_req, reply) => reply.header('cache-control', 'no-cache').type('application/javascript; charset=utf-8').send(readFileSync(new URL('./lab-tags.js', import.meta.url), 'utf8')));
app.get('/lab/lab-photos.js', (_req, reply) => reply.header('cache-control', 'no-cache').type('application/javascript; charset=utf-8').send(readFileSync(new URL('./lab-photos.js', import.meta.url), 'utf8')));
// the materials library's photos, recoloured: /lab/material-photos/denim.jpg?c=2b3a5c&s=320 (free-licence close-ups, nothing private, so open);
// ?shade=1 is the same close-up as a seamless grey shading tile, for laying the cloth's surface over a coloured flat drawing
app.get('/lab/material-photos/:file', async (req, reply) => { const m = /^([a-z0-9-]+)\.jpg$/.exec(String(req.params.file || '')); const buf = m ? await (req.query?.shade === '1' ? photoShade(m[1], req.query?.s) : photoJpeg(m[1], req.query?.c ? '#' + String(req.query.c).replace('#', '') : '', req.query?.s)).catch(() => null) : null; if (!buf) return reply.code(404).send({ error: 'Not found' }); return reply.header('cache-control', 'public, max-age=604800').type('image/jpeg').send(buf); });
app.get('/lab/lab-fit-ask.js', (_req, reply) => reply.header('cache-control', 'no-cache').type('application/javascript; charset=utf-8').send(readFileSync(new URL('./lab-fit-ask.js', import.meta.url), 'utf8')));
app.get('/lab/lab-brush.js', (_req, reply) => reply.header('cache-control', 'no-cache').type('application/javascript; charset=utf-8').send(readFileSync(new URL('./lab-brush.js', import.meta.url), 'utf8'))); // brush tips, shared by the Studio's picture and flats
app.get('/lab/lab-trace.js', (_req, reply) => reply.header('cache-control', 'no-cache').type('application/javascript; charset=utf-8').send(readFileSync(new URL('./lab-trace.js', import.meta.url), 'utf8'))); // brush tips, shared by the Studio's picture and flats
app.get('/lab/lab-filters.js', (_req, reply) => reply.header('cache-control', 'no-cache').type('application/javascript; charset=utf-8').send(readFileSync(new URL('./lab-filters.js', import.meta.url), 'utf8'))); // brush tips, shared by the Studio's picture and flats
app.get('/lab/lab-fonts.js', (_req, reply) => reply.header('cache-control', 'no-cache').type('application/javascript; charset=utf-8').send(readFileSync(new URL('./lab-fonts.js', import.meta.url), 'utf8'))); // brush tips, shared by the Studio's picture and flats
app.get('/lab/lab-type-draw.js', (_req, reply) => reply.header('cache-control', 'no-cache').type('application/javascript; charset=utf-8').send(readFileSync(new URL('./lab-type-draw.js', import.meta.url), 'utf8'))); // brush tips, shared by the Studio's picture and flats
app.get('/lab/lab-fabric-fit.js', (_req, reply) => reply.header('cache-control', 'no-cache').type('application/javascript; charset=utf-8').send(readFileSync(new URL('./lab-fabric-fit.js', import.meta.url), 'utf8')));
app.get('/lab/lab-recipe.js', (_req, reply) => reply.header('cache-control', 'no-cache').type('application/javascript; charset=utf-8').send(readFileSync(new URL('./lab-recipe.js', import.meta.url), 'utf8')));
// the picture of anything a piece can start from (a product type, a plush shape, an engineered product, a library bag or shoe): the recipe menu and the sketch pack
app.get('/lab/lab-base-art.js', (_req, reply) => reply.header('cache-control', 'no-cache').type('application/javascript; charset=utf-8').send(readFileSync(new URL('./lab-base-art.js', import.meta.url), 'utf8')));
app.get('/lab/lab-swatches.js', (_req, reply) => reply.header('cache-control', 'no-cache').type('application/javascript; charset=utf-8').send(readFileSync(new URL('./lab-swatches.js', import.meta.url), 'utf8')));
// the flats page runs inside the Design workspace (/lab/studio) in a frame: it may be framed by this site's own pages and nobody else's
app.get('/lab/flats', (_req, reply) => reply.header('cache-control', PAGE_CC).header('content-security-policy', "upgrade-insecure-requests; default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob: https:; connect-src 'self' https://thefuturebasics.com; frame-ancestors 'self'; base-uri 'self'; form-action 'self'").type('text/html').send(readFileSync(new URL('./lab-flats.html', import.meta.url), 'utf8')));
// a shoe's drawing (src/lab-shoe-draw.js) in the same Studio frame
app.get('/lab/shoe-flats', (_req, reply) => reply.header('cache-control', PAGE_CC).header('content-security-policy', "upgrade-insecure-requests; default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob: https:; connect-src 'self' https://thefuturebasics.com; frame-ancestors 'self'; base-uri 'self'; form-action 'self'").type('text/html').send(readFileSync(new URL('./lab-shoe-flats.html', import.meta.url), 'utf8')));
// the pattern page runs inside Design (/lab/studio) in a frame, like the flats; its drafting is shared with the service (src/lab-pattern.js)
app.get('/lab/pattern', (_req, reply) => reply.header('cache-control', PAGE_CC).header('content-security-policy', "upgrade-insecure-requests; default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob:; connect-src 'self'; frame-ancestors 'self'; base-uri 'self'; form-action 'self'").type('text/html').send(readFileSync(new URL('./lab-pattern.html', import.meta.url), 'utf8')));
app.get('/lab/lab-footwear.js', (_req, reply) => reply.header('cache-control', 'no-cache').type('application/javascript; charset=utf-8').send(readFileSync(new URL('./lab-footwear.js', import.meta.url), 'utf8')));
app.get('/lab/lab-footwear-views.js', (_req, reply) => reply.header('cache-control', 'no-cache').type('application/javascript; charset=utf-8').send(readFileSync(new URL('./lab-footwear-views.js', import.meta.url), 'utf8')));
app.get('/lab/lab-sketch.js', (_req, reply) => reply.header('cache-control', 'no-cache').type('application/javascript; charset=utf-8').send(readFileSync(new URL('./lab-sketch.js', import.meta.url), 'utf8')));
app.get('/lab/lab-logos.js', (_req, reply) => reply.header('cache-control', 'no-cache').type('application/javascript; charset=utf-8').send(readFileSync(new URL('./lab-logos.js', import.meta.url), 'utf8')));
app.get('/lab/lab-lines.js', (_req, reply) => reply.header('cache-control', 'no-cache').type('application/javascript; charset=utf-8').send(readFileSync(new URL('./lab-lines.js', import.meta.url), 'utf8')));
app.get('/lab/lab-dxf.js', (_req, reply) => reply.header('cache-control', 'no-cache').type('application/javascript; charset=utf-8').send(readFileSync(new URL('./lab-dxf.js', import.meta.url), 'utf8')));
app.get('/lab/lab-looks.js', (_req, reply) => reply.header('cache-control', 'no-cache').type('application/javascript; charset=utf-8').send(readFileSync(new URL('./lab-looks.js', import.meta.url), 'utf8')));
app.get('/lab/lab-plush-views.js', (_req, reply) => reply.header('cache-control', 'no-cache').type('application/javascript; charset=utf-8').send(readFileSync(new URL('./lab-plush-views.js', import.meta.url), 'utf8')));
app.get('/lab/lab-plush-parts.js', (_req, reply) => reply.header('cache-control', 'no-cache').type('application/javascript; charset=utf-8').send(readFileSync(new URL('./lab-plush-parts.js', import.meta.url), 'utf8')));
app.get('/lab/lab-plush-worker.js', (_req, reply) => reply.header('cache-control', 'no-cache').type('application/javascript; charset=utf-8').send(readFileSync(new URL('./lab-plush-worker.js', import.meta.url), 'utf8')));
// the plush picker's pictures: every plush in the library and every part, drawn by scripts/plush-pictures.mjs
app.get('/lab/plush-pictures/:file', (req, reply) => {
  const f = String(req.params.file || ''); if (!/^[a-z0-9-]+\.webp$/i.test(f)) return reply.code(404).send('Not found');
  try { return reply.header('cache-control', 'public, max-age=86400').type('image/webp').send(readFileSync(new URL(`./plush-pictures/${f}`, import.meta.url))); } catch { return reply.code(404).send('Not found'); }
});
app.get('/lab/lab-plush-soft.js',(_req, reply) => reply.header('cache-control', 'no-cache').type('application/javascript; charset=utf-8').send(readFileSync(new URL('./lab-plush-soft.js', import.meta.url), 'utf8')));
app.get('/lab/lab-last-shell.js',(_req, reply) => reply.header('cache-control', 'no-cache').type('application/javascript; charset=utf-8').send(readFileSync(new URL('./lab-last-shell.js', import.meta.url), 'utf8')));
app.get('/lab/lab-pattern.js', (_req, reply) => reply.header('cache-control', 'no-cache').type('application/javascript; charset=utf-8').send(readFileSync(new URL('./lab-pattern.js', import.meta.url), 'utf8')));
app.get('/lab/lab-construction.js', (_req, reply) => reply.header('cache-control', 'no-cache').type('application/javascript; charset=utf-8').send(readFileSync(new URL('./lab-construction.js', import.meta.url), 'utf8'))); // how a garment is built: read by the pattern in the browser
app.get('/lab/lab-sample-learn.js', (_req, reply) => reply.header('cache-control', 'no-cache').type('application/javascript; charset=utf-8').send(readFileSync(new URL('./lab-sample-learn.js', import.meta.url), 'utf8'))); // what the samples taught: the Pattern page cuts its pieces with it
app.get('/lab/lab-template-construction.js', (_req, reply) => reply.header('cache-control', 'no-cache').type('application/javascript; charset=utf-8').send(readFileSync(new URL('./lab-template-construction.js', import.meta.url), 'utf8'))); // how a garment is built: read by the pattern in the browser
app.get('/lab/lab-template-proportions.js', (_req, reply) => reply.header('cache-control', 'no-cache').type('application/javascript; charset=utf-8').send(readFileSync(new URL('./lab-template-proportions.js', import.meta.url), 'utf8'))); // each top's widths and sleeve traced off its sketch: read by the flats in the browser
// the engineering page (hard goods and electronics) runs inside Design in the same frame as the pattern; its engineering is shared (src/lab-assembly.js)
app.get('/lab/engineer', (_req, reply) => reply.header('cache-control', PAGE_CC).header('content-security-policy', "upgrade-insecure-requests; default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob:; connect-src 'self'; frame-ancestors 'self'; base-uri 'self'; form-action 'self'").type('text/html').send(readFileSync(new URL('./lab-engineer.html', import.meta.url), 'utf8')));
// the engineering measured against known products (staff; src/lab-benchmark.js)
app.get('/lab/images/trial', (_req, reply) => reply.header('cache-control', PAGE_CC).header('content-security-policy', "upgrade-insecure-requests; default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob: https:; connect-src 'self'; frame-ancestors 'self'; base-uri 'self'; form-action 'self'").type('text/html').send(readFileSync(new URL('./lab-image-trial.html', import.meta.url), 'utf8')));
app.get('/lab/engineering/benchmark', (_req, reply) => reply.header('cache-control', PAGE_CC).header('content-security-policy', "upgrade-insecure-requests; default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob: https:; connect-src 'self'; frame-ancestors 'self'; base-uri 'self'; form-action 'self'").type('text/html').send(readFileSync(new URL('./lab-benchmark.html', import.meta.url), 'utf8')));
// the flats and the picture in real use (staff; src/lab-trip-routes.js)
app.get('/lab/trip', (_req, reply) => reply.header('cache-control', PAGE_CC).header('content-security-policy', "upgrade-insecure-requests; default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob: https:; connect-src 'self'; frame-ancestors 'self'; base-uri 'self'; form-action 'self'").type('text/html').send(readFileSync(new URL('./lab-trip.html', import.meta.url), 'utf8')));
app.get('/lab/lab-assembly.js', (_req, reply) => reply.header('cache-control', 'no-cache').type('application/javascript; charset=utf-8').send(readFileSync(new URL('./lab-assembly.js', import.meta.url), 'utf8')));
app.get('/lab/lab-forms.js', (_req, reply) => reply.header('cache-control', 'no-cache').type('application/javascript; charset=utf-8').send(readFileSync(new URL('./lab-forms.js', import.meta.url), 'utf8')));
app.get('/lab/lab-parts3d.js', (_req, reply) => reply.header('cache-control', 'no-cache').type('application/javascript; charset=utf-8').send(readFileSync(new URL('./lab-parts3d.js', import.meta.url), 'utf8')));
// three.js for the engineering page's 3D view, from this site (the pages load no outside scripts): the build and the few addons it imports
const THREE_DIR = new URL('../node_modules/three/', import.meta.url);
app.get('/lab/vendor/three/*', (req, reply) => {
  const rel = String(req.params['*'] || '');
  if (!/^(build\/three\.(module|core)\.js|examples\/jsm\/(controls|environments|utils)\/[A-Za-z0-9]+\.js)$/.test(rel)) return reply.code(404).send({ error: 'Not found' });
  let body; try { body = readFileSync(new URL(rel, THREE_DIR), 'utf8'); } catch { return reply.code(404).send({ error: 'Not found' }); }
  return reply.header('cache-control', 'public, max-age=2592000, immutable').type('application/javascript; charset=utf-8').send(body);
});
app.get('/lab/lab-neck.js', (_req, reply) => reply.header('cache-control', 'no-cache').type('application/javascript; charset=utf-8').send(readFileSync(new URL('./lab-neck.js', import.meta.url), 'utf8')));
app.get('/lab/lab-wash.js', (_req, reply) => reply.header('cache-control', 'no-cache').type('application/javascript; charset=utf-8').send(readFileSync(new URL('./lab-wash.js', import.meta.url), 'utf8')));
app.get('/lab/lab-goods.js', (_req, reply) => reply.header('cache-control', 'no-cache').type('application/javascript; charset=utf-8').send(readFileSync(new URL('./lab-goods.js', import.meta.url), 'utf8')));
app.get('/lab/lab-flat-panels.js', (_req, reply) => reply.header('cache-control', 'no-cache').type('application/javascript; charset=utf-8').send(readFileSync(new URL('./lab-flat-panels.js', import.meta.url), 'utf8')));
app.get('/lab/lab-flats.js', (_req, reply) => reply.header('cache-control', 'no-cache').type('application/javascript; charset=utf-8').send(readFileSync(new URL('./lab-flats.js', import.meta.url), 'utf8')));
app.get('/lab/flats.js', (_req, reply) => reply.header('cache-control', 'no-cache').type('application/javascript; charset=utf-8').send(readFileSync(new URL('./lab-flats.js', import.meta.url), 'utf8')));
// the flat-sketch pack is large (nearly 400 sketches, their measurements and the add-on parts), so the text files go gzipped to any browser that takes it
const packGz = new Map(), sendPack = (req, reply, rel, type, maxAge) => {
  let body; try { body = readFileSync(new URL(rel, import.meta.url)); } catch { return reply.code(404).send('Not found'); }
  reply.header('cache-control', `public, max-age=${maxAge}`).header('vary', 'accept-encoding').type(type);
  if (!/\bgzip\b/.test(String(req.headers['accept-encoding'] || ''))) return reply.send(body);
  const key = `${rel}:${body.length}`; if (!packGz.has(key)) packGz.set(key, gzipSync(body));
  return reply.header('content-encoding', 'gzip').send(packGz.get(key));
};
app.get('/lab/lab-flat-templates.js', (req, reply) => sendPack(req, reply, './lab-flat-templates.js', 'application/javascript; charset=utf-8', 300));
app.get('/lab/lab-flat-parts.js', (req, reply) => sendPack(req, reply, './lab-flat-parts.js', 'application/javascript; charset=utf-8', 300));
// the flat sketches the technical flats are drawn from (from the purchased flat-sketch pack: served to the Design Lab pages, not listed anywhere),
// their thumbnails for the picker, and the add-on parts (pockets, zips, collars, trims, buttons) cut from the pack's add-on sheets
app.get('/lab/flat-templates/:file', (req, reply) => {
  const f = String(req.params.file || ''); if (!/^[a-z0-9-]+\.svg$/.test(f)) return reply.code(404).send('Not found');
  return sendPack(req, reply, `./flat-templates/${f}`, 'image/svg+xml', 86400);
});
// a sketch's silhouette, for colouring the garment inside it and nothing outside it (src/lab-flat-mask.js); made once per sketch, then kept
app.get('/lab/flat-masks/:file', async (req, reply) => {
  const f = String(req.params.file || ''); if (!/^[a-z0-9-]+\.png$/.test(f)) return reply.code(404).send('Not found');
  const svg = f.replace(/\.png$/, '.svg');
  try { const png = await flatMaskFor(svg, file => readFileSync(new URL(`./flat-templates/${file}`, import.meta.url)), file => readFileSync(new URL(`./flat-templates/masks/${file}`, import.meta.url))); return reply.header('cache-control', 'public, max-age=604800').type('image/png').send(png); }
  catch { return reply.code(404).send('Not found'); }
});
// the library of bag flats (original drawings in panels, src/bag-templates, built by scripts/bag-templates/build.mjs): the list and the thumbnails;
// each bag's drawings come through the API (/v1/lab/library/bags/:id)
app.get('/lab/lab-bag-templates.js', (req, reply) => sendPack(req, reply, './lab-bag-templates.js', 'application/javascript; charset=utf-8', 300));
app.get('/lab/bag-templates/thumbs/:file', (req, reply) => {
  const f = String(req.params.file || ''); if (!/^[a-z0-9-]+\.webp$/.test(f)) return reply.code(404).send('Not found');
  try { return reply.header('cache-control', 'public, max-age=86400').type('image/webp').send(readFileSync(new URL(`./bag-templates/thumbs/${f}`, import.meta.url))); } catch { return reply.code(404).send('Not found'); }
});
// the library of footwear flats (src/footwear-templates, built by scripts/footwear-templates/build.mjs): the list and the thumbnails
app.get('/lab/lab-footwear-templates.js', (req, reply) => sendPack(req, reply, './lab-footwear-templates.js', 'application/javascript; charset=utf-8', 300));
app.get('/lab/footwear-templates/thumbs/:file', (req, reply) => {
  const f = String(req.params.file || ''); if (!/^[a-z0-9-]+\.webp$/.test(f)) return reply.code(404).send('Not found');
  try { return reply.header('cache-control', 'public, max-age=86400').type('image/webp').send(readFileSync(new URL(`./footwear-templates/thumbs/${f}`, import.meta.url))); } catch { return reply.code(404).send('Not found'); }
});
app.get('/lab/flat-templates/thumbs/:file', (req, reply) => {
  const f = String(req.params.file || ''); if (!/^[a-z0-9-]+\.webp$/.test(f)) return reply.code(404).send('Not found');
  try { return reply.header('cache-control', 'public, max-age=86400').type('image/webp').send(readFileSync(new URL(`./flat-templates/thumbs/${f}`, import.meta.url))); } catch { return reply.code(404).send('Not found'); }
});
app.get('/lab/flat-parts/:file', (req, reply) => {
  const f = String(req.params.file || ''), ext = /^[a-z0-9-]+\.(webp|png)$/.exec(f)?.[1]; if (!ext) return reply.code(404).send('Not found'); // the pack's parts are WebP; the ones we draw are PNG
  try { return reply.header('cache-control', 'public, max-age=86400').type(`image/${ext}`).send(readFileSync(new URL(`./flat-parts/${f}`, import.meta.url))); } catch { return reply.code(404).send('Not found'); }
});
app.get('/lab/finish.js', (_req, reply) => reply.header('cache-control', 'no-cache').type('application/javascript; charset=utf-8').send(readFileSync(new URL('./lab-finish.js', import.meta.url), 'utf8')));
app.get('/signature', (_req, reply) => reply.header('cache-control', PAGE_CC).type('text/html').send(readFileSync(new URL('./signature.html', import.meta.url), 'utf8')));
app.get('/team', (_req, reply) => reply.header('cache-control', PAGE_CC).type('text/html').send(readFileSync(new URL('./team.html', import.meta.url), 'utf8')));
app.get('/brand', (_req, reply) => reply.header('cache-control', PAGE_CC).type('text/html').send(readFileSync(new URL('./brand.html', import.meta.url), 'utf8')));
registerBrandRoutes(app, { authenticate, adminOnly });
app.get('/admin', sendAdmin);
app.get('/clients/:id', sendAdmin);
app.get('/platform', sendAdmin);
app.get('/platform/map',(_req,reply)=>reply.header('cache-control',PAGE_CC).type('text/html').send(readFileSync(new URL('./platform-map.html',import.meta.url),'utf8')));
app.get('/hub', sendClientHub);
app.get('/projects/:id', async (req,reply)=>String(req.headers.host||'').toLowerCase().startsWith('work.')?sendAdmin(req,reply):sendClientHub(req,reply));
// Tech pack page: editor on work., read-only viewer on the client hub, token viewer for factories.
const sendTechPack=(_req,reply)=>reply.header('cache-control',PAGE_CC).type('text/html').send(readFileSync(new URL('./techpack.html',import.meta.url),'utf8'));
const sendStart=(_req,reply)=>reply.header('cache-control',PAGE_CC).type('text/html').send(readFileSync(new URL('./start.html',import.meta.url),'utf8'));
app.get('/start', sendStart);
// Public prices: what one pack costs, the membership when there is one, and whether the gate is on (when it is off every pack is free). The page and /start read the same numbers.
app.get('/pricing',(_req,reply)=>reply.header('cache-control',PAGE_CC).type('text/html').send(readFileSync(new URL(labPlans.on()?'./plans.html':'./pricing.html',import.meta.url),'utf8'))); // plans.html once the Design Lab's plans are switched on (src/lab-plans.js)
// the design service's packages (Design Lab work for a client): a price shows only when one is set, otherwise the page says "Quoted"
const designPrice=v=>{const n=Number(v);return Number.isFinite(n)&&n>0?Math.round(n):null};
app.get('/v1/pricing',async(_req,reply)=>{const p=techPackPricing();return reply.header('cache-control','public, max-age=60').send({single:p.single,membership:p.membership?{amountCents:p.membership.amountCents,currency:p.membership.currency,period:p.membership.period,url:p.membership.url}:null,billing:billingOn(),
  design:{pieceCents:designPrice(process.env.DESIGN_PIECE_PRICE_CENTS),lineCents:designPrice(process.env.DESIGN_LINE_PRICE_CENTS),contactUrl:process.env.DESIGN_CONTACT_URL||'https://thefuturebasics.com/pages/contact'},lab:labAccess.pricing(),labPlans:labPlans.on()?labPlans.offer():null})});
// Account sign-up without a tech pack: a short form that opens a hub room straight away (see POST /v1/public/join).
app.get('/join',(_req,reply)=>reply.header('cache-control',PAGE_CC).type('text/html').send(readFileSync(new URL('./join.html',import.meta.url),'utf8')));
// The same page on a short address for texting: /j, or /j/kyle with the sender's name on it (and kept on the room as where it came from).
// Only a handle that belongs to a staff member is believed; any other path is the plain page.
async function staffFor(handle){const h=cleanHandle(handle);if(!h)return null;const u=(await pool.query(`select name,email from users where role='admin' and lower(email) like '%@thefuturebasics.com' and left(trim(both '-' from regexp_replace(lower(split_part(email,'@',1)),'[^a-z0-9-]','-','g')),30)=$1 limit 1`,[h])).rows[0];return u?{handle:h,first:(String(u.name||'').trim().split(/\s+/)[0]||h).replace(/^./,c=>c.toUpperCase())}:null}
const sendJoinShort=async (req,reply)=>{
  const who=await staffFor(req.params?.handle).catch(()=>null);let html=readFileSync(new URL('./join.html',import.meta.url),'utf8');
  html=html.replace('<!--shared-by-->',who?`<span class="meta sharedby">${emailEscape(who.first)} sent you this link</span>`:'').replace('<body>',`<body data-ref="${who?who.handle:''}">`);
  return reply.header('cache-control','no-store, max-age=0').type('text/html').send(html);
};
app.get('/j',sendJoinShort);
app.get('/j/:handle',sendJoinShort);
// Staff: my link to text to a new customer, with the words to send. Optionally filled in for one person (?name=&email=&company=).
app.get('/v1/admin/join-link',{preHandler:[authenticate,adminOnly]},async(req)=>{
  const handle=staffHandle(req.auth.email),me=(await pool.query('select name from users where id=$1',[req.auth.sub])).rows[0],from=(String(me?.name||'').trim().split(/\s+/)[0]||'').replace(/^./,c=>c.toUpperCase()),q=req.query||{};
  const link=joinLink(clientHubUrl,{handle,name:q.name,email:q.email,company:q.company}),first=String(q.name||'').trim().split(/\s+/)[0];
  return {handle,link,general:joinLink(clientHubUrl,{handle}),text:textFor({link,from,to:/@/.test(first)?'':first})};
});
// Client guide: how the hub works, with screenshots and an FAQ, plus the same guide as a PDF.
const helpAssets=new URL('./help-assets/',import.meta.url);
// The trade-fair page (the QR on the cards): brands start a tech pack, factories sign up for a referral link. Bilingual (see hub-i18n.js).
app.get('/booth',(_req,reply)=>reply.header('cache-control',PAGE_CC).type('text/html').send(readFileSync(new URL('./booth.html',import.meta.url),'utf8')));
app.get('/fair',(_req,reply)=>reply.header('cache-control',PAGE_CC).type('text/html').send(readFileSync(new URL('./fair.html',import.meta.url),'utf8')));
// The factory sign-up as a home-screen tile (Add to Home Screen on the fair page): opens the factory door in Chinese, full screen, ready to hand across a table.
app.get('/factory-signup.webmanifest',(_req,reply)=>reply.header('cache-control','public, max-age=3600').type('application/manifest+json').send({id:'/fair?side=factory',name:'Future Basics Factory Sign-up',short_name:'FB Factory',description:'Factories: get your own link for your buyers.',start_url:'/fair?side=factory&lang=zh&src=tile',scope:'/',display:'standalone',background_color:'#f6f6f2',theme_color:'#141416',icons:[{src:'/icons/icon-192.png',sizes:'192x192',type:'image/png'},{src:'/icons/icon-512.png',sizes:'512x512',type:'image/png'},{src:'/icons/icon-maskable-512.png',sizes:'512x512',type:'image/png',purpose:'maskable'}]}));
app.get('/hub-i18n.js',(_req,reply)=>reply.header('cache-control','no-cache').type('application/javascript').send(readFileSync(new URL('./hub-i18n.js',import.meta.url),'utf8')));
app.get('/qrcode.js',(_req,reply)=>reply.header('cache-control','public, max-age=86400').type('application/javascript').send(readFileSync(new URL('./qrcode.js',import.meta.url),'utf8'))); // qrcode-generator, MIT (Kazuhiko Arase)
app.get('/help',(_req,reply)=>reply.header('cache-control',PAGE_CC).type('text/html').send(readFileSync(new URL('./help.html',import.meta.url),'utf8')));
app.get('/how-it-works',(_req,reply)=>reply.redirect('/help'));
app.get('/help/guide.pdf',(_req,reply)=>{try{return reply.header('cache-control','no-cache').header('content-disposition','inline; filename="future-basics-client-hub-guide.pdf"').type('application/pdf').send(readFileSync(new URL('future-basics-client-hub-guide.pdf',helpAssets)))}catch{return reply.code(404).send({error:'Guide PDF not built yet'})}});
app.get('/help/assets/:file',(req,reply)=>{const f=String(req.params.file||'');if(!/^[a-z0-9-]+\.(jpg|png|webp)$/.test(f)&&f!=='make-walk.json')return reply.code(404).send({error:'Not found'});try{return reply.header('cache-control',f.endsWith('.json')?'public, max-age=3600':'public, max-age=86400').header('cross-origin-resource-policy','cross-origin').type(f.endsWith('.json')?'application/json':f.endsWith('.png')?'image/png':f.endsWith('.webp')?'image/webp':'image/jpeg').send(readFileSync(new URL(f,helpAssets)))}catch{return reply.code(404).send({error:'Not found'})}}); // make-walk.json: the Make page's walkthrough (scripts/make-walkthrough.mjs)
// Home-screen icon and web app manifest: the hub installs as a standalone app, the work console keeps opening in the browser so Google sign-in round-trips cleanly.
const iconDir=new URL('./icons/',import.meta.url);
app.get('/manifest.webmanifest',(req,reply)=>{const work=/^work\./i.test(String(req.headers.host||''));return reply.header('cache-control','public, max-age=3600').type('application/manifest+json').send({name:work?'Future Basics Work':'Future Basics',short_name:work?'FB Work':'Future Basics',start_url:'/',scope:'/',display:work?'browser':'standalone',background_color:'#141416',theme_color:'#141416',icons:[{src:'/icons/icon-192.png',sizes:'192x192',type:'image/png'},{src:'/icons/icon-512.png',sizes:'512x512',type:'image/png'},{src:'/icons/icon-maskable-512.png',sizes:'512x512',type:'image/png',purpose:'maskable'}]})});
// The Design Lab installs as its own home-screen app (an iPad with a Pencil is how many designers work): standalone on both hosts, opening on
// the Lab, scoped to the whole site so signing in (an emailed code, for staff and clients alike) stays inside the app.
app.get('/lab.webmanifest',(_req,reply)=>reply.header('cache-control','public, max-age=3600').type('application/manifest+json').send({id:'/lab',name:'Future Basics Design Lab',short_name:'Design Lab',description:'Plan a line, design it on the picture and the flats, and send it to a tech pack.',start_url:'/lab',scope:'/',display:'standalone',orientation:'any',background_color:'#141416',theme_color:'#141416',icons:[{src:'/icons/icon-192.png',sizes:'192x192',type:'image/png'},{src:'/icons/icon-512.png',sizes:'512x512',type:'image/png'},{src:'/icons/icon-maskable-512.png',sizes:'512x512',type:'image/png',purpose:'maskable'}]}));
// The tech pack tool installs as its own home-screen app: a separate id and icon, opening straight into /start.
app.get('/tech-pack.webmanifest',(_req,reply)=>reply.header('cache-control','public, max-age=3600').type('application/manifest+json').send({id:'/start',name:'Future Basics Tech Pack',short_name:'Tech Pack',description:'Turn any image into a factory-ready tech pack.',start_url:'/start?utm_source=homescreen&utm_medium=app',scope:'/',display:'standalone',background_color:'#f3f4f1',theme_color:'#141416',icons:[{src:'/icons/techpack-v3-192.png',sizes:'192x192',type:'image/png'},{src:'/icons/techpack-v3-512.png',sizes:'512x512',type:'image/png'},{src:'/icons/techpack-v3-maskable-512.png',sizes:'512x512',type:'image/png',purpose:'maskable'}]}));
app.get('/icons/:file',(req,reply)=>{const f=String(req.params.file||'');if(!/^[a-z0-9-]+\.(png|svg)$/.test(f))return reply.code(404).send({error:'Not found'});try{return reply.header('cache-control','public, max-age=604800').type(f.endsWith('.svg')?'image/svg+xml':'image/png').send(readFileSync(new URL(f,iconDir)))}catch{return reply.code(404).send({error:'Not found'})}});
app.get('/apple-touch-icon.png',(_req,reply)=>reply.redirect('/icons/apple-touch-icon.png'));
app.get('/favicon.ico',(_req,reply)=>reply.redirect('/icons/icon-192.png'));
// The shared chat thread (script and styles), used by the Message Center, the room's project thread and the hub's project messages.
// Pip, the helper mouse: a guide that follows the pointer and walks a person through the page (see helper.js and docs/helper-mouse.md)
app.get('/sign-pad.js',(_req,reply)=>reply.header('cache-control','no-cache').type('application/javascript').send(readFileSync(new URL('./sign-pad.js',import.meta.url),'utf8'))); // signing with a finger: contracts and quotes
app.get('/feedback.js',(_req,reply)=>reply.header('cache-control','no-cache').type('application/javascript').send(readFileSync(new URL('./feedback.js',import.meta.url),'utf8')));
app.get('/helper.js',(_req,reply)=>reply.header('cache-control','no-cache').type('application/javascript').send(readFileSync(new URL('./helper.js',import.meta.url),'utf8')));
// a long wait, shown: the card that says what a slow request is on right now (see wait.js and progress.js)
app.get('/wait.js',(_req,reply)=>reply.header('cache-control','no-cache').type('application/javascript').send(readFileSync(new URL('./wait.js',import.meta.url),'utf8')));
app.get('/ball.js',(_req,reply)=>reply.header('cache-control','public, max-age=3600').type('application/javascript').send(readFileSync(new URL('./ball.js',import.meta.url),'utf8')));
app.get('/categories.js',(_req,reply)=>reply.header('cache-control','public, max-age=3600').type('application/javascript').send(readFileSync(new URL('./categories.js',import.meta.url),'utf8')));
app.get('/sample-review.js',(_req,reply)=>reply.header('cache-control','no-cache').type('application/javascript').send(readFileSync(new URL('./sample-review.js',import.meta.url),'utf8')));
app.get('/sample-form.js',(_req,reply)=>reply.header('cache-control','no-cache').type('application/javascript').send(readFileSync(new URL('./sample-form.js',import.meta.url),'utf8')));
// the sample corrections form: one page for the room's team and for staff (the page reads which from the host, as the tech pack does)
// the shared workspace (team chat, the board, who is on what) and the presence script every page with something open uses
app.get('/workspace',(_req,reply)=>reply.header('cache-control',PAGE_CC).type('text/html').send(readFileSync(new URL('./workspace.html',import.meta.url),'utf8')));
app.get('/presence.js',(_req,reply)=>reply.header('cache-control','no-cache').type('application/javascript').send(readFileSync(new URL('./presence.js',import.meta.url),'utf8')));
app.get('/samples/:productId',(_req,reply)=>reply.header('cache-control',PAGE_CC).type('text/html').send(readFileSync(new URL('./sample-form.html',import.meta.url),'utf8')));
app.get('/commercial.js',(_req,reply)=>reply.header('cache-control','no-cache').type('application/javascript').send(readFileSync(new URL('./commercial.js',import.meta.url),'utf8')));
app.get('/elec.js',(_req,reply)=>reply.header('cache-control','public, max-age=3600').type('application/javascript').send(readFileSync(new URL('./elec.js',import.meta.url),'utf8')));
app.get('/pantone-c.js',(_req,reply)=>reply.header('cache-control','public, max-age=3600').type('application/javascript').send(readFileSync(new URL('./pantone-c.js',import.meta.url),'utf8')));
app.get('/stl-viewer.js',(_req,reply)=>reply.header('cache-control','no-cache').type('application/javascript').send(readFileSync(new URL('./stl-viewer.js',import.meta.url),'utf8')));
app.get('/tp-units.js',(_req,reply)=>reply.header('cache-control','no-cache').type('application/javascript').send(readFileSync(new URL('./tp-units.js',import.meta.url),'utf8')));
app.get('/tp-i18n.js',(_req,reply)=>reply.header('cache-control','no-cache').type('application/javascript').send(readFileSync(new URL('./tp-i18n.js',import.meta.url),'utf8')));
app.get('/picker.js',(_req,reply)=>reply.header('cache-control','no-cache').type('application/javascript').send(readFileSync(new URL('./picker.js',import.meta.url),'utf8')));
app.get('/chat.js',(_req,reply)=>reply.header('cache-control','no-cache').type('application/javascript').send(readFileSync(new URL('./chat.js',import.meta.url),'utf8')));
// Self-hosted fonts (see src/fonts/fonts.css): the file names are fixed, so they cache for a year.
const FONT_FILES=new Set(['fonts.css','space-grotesk-latin.woff2','space-grotesk-latin-ext.woff2','ibm-plex-mono-400.woff2','ibm-plex-mono-500.woff2']);
app.get('/fonts/:file',(req,reply)=>{const f=String(req.params.file);if(!FONT_FILES.has(f))return reply.code(404).send({error:'Not found'});
  return reply.header('cache-control',f.endsWith('.css')?'public, max-age=3600':'public, max-age=31536000, immutable').header('access-control-allow-origin','*').type(f.endsWith('.css')?'text/css':'font/woff2').send(readFileSync(new URL('./fonts/'+f,import.meta.url)))});
// the Studio's open-source fonts (src/lab-fonts.js, src/fonts/lab/LICENSES.txt): only the files in that folder
const LAB_FONT_FILES=new Set(readdirSync(new URL('./fonts/lab/',import.meta.url)).filter(f=>/^[a-z0-9-]+\.(woff2|css|txt)$/.test(f)));
app.get('/fonts/lab/:file',(req,reply)=>{const f=String(req.params.file);if(!LAB_FONT_FILES.has(f))return reply.code(404).send({error:'Not found'});
  return reply.header('cache-control',f.endsWith('.woff2')?'public, max-age=31536000, immutable':'public, max-age=3600').type(f.endsWith('.css')?'text/css':f.endsWith('.txt')?'text/plain; charset=utf-8':'font/woff2').send(readFileSync(new URL('./fonts/lab/'+f,import.meta.url)))});
// the shared daylight look of the hub and the console (see cue.css), loaded last on each of their pages
// the pages' own scripts and styles are 'no-cache': a phone keeping a five-minute-old copy after a deploy showed the old look under the new page
app.get('/cue.css',(_req,reply)=>reply.header('cache-control','no-cache').type('text/css').send(readFileSync(new URL('./cue.css',import.meta.url),'utf8')));
app.get('/chat.css',(_req,reply)=>reply.header('cache-control','no-cache').type('text/css').send(readFileSync(new URL('./chat.css',import.meta.url),'utf8')));
app.get('/photo-prep.js',(_req,reply)=>reply.header('cache-control','no-cache').type('application/javascript').send(readFileSync(new URL('./photo-prep.js',import.meta.url),'utf8')));
app.get('/tech-packs/new', sendStart);
app.get('/tech-packs/:productId', sendTechPack);
const sendConsign=(_req,reply)=>reply.header('cache-control',PAGE_CC).type('text/html').send(readFileSync(new URL('./consign.html',import.meta.url),'utf8'));
app.get('/consign', sendConsign);
app.get('/consign/:id', sendConsign);
app.get('/tp/:token', (_req, reply) => reply.header('cache-control', 'no-store, max-age=0').type('text/html').send(readFileSync(new URL('./techpack.html', import.meta.url), 'utf8'))); // a secret link: never kept by the browser (the same page, signed in, is kept: see src/page-cache.js)
app.get('/i/:code',(_req,reply)=>reply.header('cache-control','no-store, max-age=0').header('referrer-policy','no-referrer').type('text/html').send(readFileSync(new URL('./invite.html',import.meta.url),'utf8')));
app.get('/print/:id',(_req,reply)=>reply.header('cache-control',PAGE_CC).type('text/html').send(readFileSync(new URL('./print.html',import.meta.url),'utf8')));
app.get('/v1/public/config', async () => ({ workHubUrl, clientHubUrl, startProjectUrl, googleSsoEnabled }));
// Build one now, on the Make page: the recipe menu's flats and what the piece's tech pack would say; no sign-in and no AI (src/make-demo.js)
registerMakeDemoRoutes(app, { allowed: publicIntakeAllowed, log: app.log });
app.get('/v1/session', { preHandler: authenticate }, async (req, reply) => {
  const client = (await pool.query('select id,slug,name,status,archived_at,onboarding_status from clients where id=$1', [req.auth.clientId])).rows[0];
  if (!client || (req.auth.role !== 'admin' && (client.archived_at || ['archive','archived'].includes(client.status)))) return reply.code(404).send({ error: 'Client workspace not found' });
  return { user: { id: req.auth.sub, email: req.auth.email, role: req.auth.role, preview: req.auth.preview === true }, client, workHubUrl, clientHubUrl };
});
// Sign out everywhere: every session issued before now stops working (the API sign-in and the Lab page cookie), on every device.
// A person does it for themselves; Future Basics staff do it for a client's person, and only Danielle and Kyle for someone on the team.
app.post('/v1/session/sign-out-everywhere',{preHandler:authenticate},async req=>{await signOutEverywhere(req.auth.sub);app.log.info({user:req.auth.sub},'signed out everywhere');return{ok:true}});
app.post('/v1/admin/users/:id/sign-out',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  if(!/^[0-9a-f-]{36}$/i.test(String(req.params.id)))return reply.code(404).send({error:'No one by that id'});
  const u=(await pool.query('select id,email,role from users where id=$1',[req.params.id])).rows[0];if(!u)return reply.code(404).send({error:'No one by that id'});
  if(u.role==='admin'&&u.id!==req.auth.sub&&!(req.staff||await staffAccess.reachOf(req.auth)).owner)return reply.code(403).send({error:'Only Danielle and Kyle can sign someone on the team out'});
  await signOutEverywhere(u.id);app.log.info({user:u.id,by:req.auth.sub},'signed out everywhere by staff');return{ok:true,email:u.email}});
app.post('/v1/admin/clients/:id/preview-session',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const client=(await pool.query('select id,slug,name from clients where id=$1 and slug<>\'future-basics\'',[req.params.id])).rows[0];if(!client)return reply.code(404).send({error:'Client not found'});
  const code=randomBytes(32).toString('base64url');await pool.query(`insert into preview_sessions(code_hash,admin_user_id,client_id,expires_at)
    values($1,$2,$3,now()+interval '5 minutes')`,[hash(code),req.auth.sub,client.id]);
  const hubUrl=clientHubUrl;
  return {url:`${hubUrl}#client-preview=${encodeURIComponent(code)}`,expiresInSeconds:300,sessionMinutes:15,client};
});
app.get('/v1/admin/dashboard', {preHandler:[authenticate,adminOnly]}, async (req)=>{
  const learning=aggregateDiffs(await learningRows(300).catch(()=>[]));
  // when this person last opened each room (or a project in it): the list puts the rooms they are working in first
  const opened=new Map(UUID_RE.test(String(req.auth?.sub||''))?(await pool.query('select client_id,opened_at from staff_room_opens where user_id=$1',[req.auth.sub]).catch(()=>({rows:[]}))).rows.map(r=>[r.client_id,r.opened_at]):[]);
  const clients=await pool.query(`select c.*,
    count(distinct p.id) filter(where not exists(select 1 from projects archived_product_project where archived_product_project.id=p.project_id
      and (archived_product_project.archived_at is not null or archived_product_project.status in ('archive','archived'))))::int product_count,
    count(distinct p.id)::int all_product_count,count(distinct r.id)::int request_count,
    count(distinct pr.id) filter(where pr.archived_at is null and pr.status not in ('archive','archived'))::int project_count,
    count(distinct pr.id)::int all_project_count,
    (select sp.shopify_image_url from products sp where sp.client_id=c.id and sp.shopify_image_url is not null order by sp.shopify_updated_at desc nulls last limit 1) cover_image_url,
    exists(select 1 from room_sites rs where rs.client_id=c.id and rs.removed_at is null) has_site,
    (select tp.product_id from tech_packs tp join products sp on sp.id=tp.product_id where sp.client_id=c.id and ${PACK_HAS_IMAGE_SQL('tp')} order by tp.updated_at desc limit 1) cover_rendering_product_id,
    (select coalesce(sum(sp.shopify_inventory_total),0)::int from products sp where sp.client_id=c.id) shopify_inventory_total,
    (select coalesce(sum(py.amount_cents),0)::bigint from payments py where py.client_id=c.id) + ${moneyPaidSql('c.id')} paid_cents,
    (select count(*)::int from payments py where py.client_id=c.id) + ${moneyPaidCountSql('c.id')} payment_count
    from clients c left join products p on p.client_id=c.id left join requests r on r.client_id=c.id left join projects pr on pr.client_id=c.id
    where c.slug<>'future-basics' group by c.id order by c.name`);
  const actions=await pool.query(`select a.id,a.title,a.status,p.title product_title,c.name client_name,av.version asset_version,ast.name asset_name
    from approvals a join products p on p.id=a.product_id join clients c on c.id=p.client_id
    left join asset_versions av on av.id=a.asset_version_id left join assets ast on ast.id=av.asset_id
    where a.status='pending' and c.archived_at is null and c.status not in ('archive','archived')
    and not exists(select 1 from projects archived_project where archived_project.id=p.project_id
      and (archived_project.archived_at is not null or archived_project.status in ('archive','archived')))
    order by a.requested_at`);
  const productionAlerts=await pool.query(`select pr.id,pr.po_number,pr.status,pr.eta_date,p.title product_title,c.name client_name
    from production_runs pr join products p on p.id=pr.product_id join clients c on c.id=p.client_id
    where (pr.status in ('blocked','delayed') or (pr.eta_date is not null and pr.eta_date<current_date and pr.status not in ('complete','delivered')))
    and c.archived_at is null and c.status not in ('archive','archived')
    and not exists(select 1 from projects archived_project where archived_project.id=p.project_id
      and (archived_project.archived_at is not null or archived_project.status in ('archive','archived')))
    order by pr.eta_date nulls last`);
  const collaboration=await pool.query(`select n.*,c.name client_name from notifications n join clients c on c.id=n.client_id
    where n.read_at is null and c.archived_at is null and c.status not in ('archive','archived') order by n.created_at desc limit 30`);
  for(const c of clients.rows)if(!c.cover_image_url&&c.cover_rendering_product_id)c.cover_image_url=renderingUrl(c.cover_rendering_product_id);
  const activeClients=clients.rows.filter(client=>!client.archived_at&&!['archive','archived'].includes(client.status));
  const archivedClients=clients.rows.filter(client=>client.archived_at||['archive','archived'].includes(client.status));
  const queues=await buildQueues(pool,{learning}).catch(err=>{app.log.warn({err:err.message},'work queues failed');reportError('web',`work queues: ${err.message}`);return null});
  // the last thing that happened in each room (a project or product changed, a message, a file, anything logged), so every room has a recency, opened or not
  const active=new Map((await pool.query(`select client_id,max(at) at from (
      select client_id,max(updated_at) at from projects group by client_id
      union all select client_id,max(updated_at) from products group by client_id
      union all select client_id,max(created_at) from activities group by client_id
      union all select client_id,max(created_at) from room_files group by client_id
      union all select p.client_id,max(pm.created_at) from project_messages pm join projects p on p.id=pm.project_id group by p.client_id
    ) x where client_id is not null group by client_id`).catch(()=>({rows:[]}))).rows.map(r=>[r.client_id,r.at]));
  // recency: this person's last visit to the room, or the room's latest activity, whichever is later (the client list sorts on it)
  for(const c of activeClients){const o=opened.get(c.id)||null,a=active.get(c.id)||null;c.last_opened_at=o;c.last_active_at=a;c.recent_at=[o,a,c.created_at].filter(Boolean).map(v=>new Date(v)).sort((x,y)=>y-x)[0]||null}
  return {clients:activeClients,archivedClients,actions:actions.rows,productionAlerts:productionAlerts.rows,collaboration:collaboration.rows,learning,queues};
});
app.post('/v1/admin/shopify/tech-pack-product',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  if(!shopifyConfigured())return reply.code(503).send({error:'Shopify is not connected'});
  return ensureTechPackProduct();
});
// ---- Platform health (staff only): live checks of every connection, background jobs, settings that are quietly wrong, and insights ----
const SHOPIFY_REQUIRED_SCOPES=['read_products','write_products','read_inventory','read_customers','write_draft_orders','read_draft_orders','read_orders'];
let healthCache=null;
app.get('/v1/admin/platform/health',{preHandler:[authenticate,adminOnly]},async req=>{
  if(!req.query?.fresh&&healthCache&&Date.now()-healthCache.at<15_000)return healthCache.body;
  const telemetry=telemetrySnapshot(),billing=await billingSummary(),techPackProduct=Boolean(await techPackProductId().catch(()=>''));
  const fail=(await pool.query(`select (select count(*) from notifications where type='tech-pack-ai' and created_at>now()-interval '24 hours' and title ilike '%credit balance%')::int credit,
    (select count(*) from tech_packs where ai_status='failed' and ai_error ilike '%on our side%' and ai_started_at>now()-interval '24 hours')::int our_side`)).rows[0];
  const specChecks=(await pool.query(`select count(*) filter(where status='done')::int done24,count(*) filter(where status='done' and render_status='failed')::int "renderFailed24",count(*) filter(where status='failed')::int failed24 from tech_pack_checks where created_at>now()-interval '24 hours'`)).rows[0];
  const studioStats=await studioToday();
  const meshStats=(await pool.query(`select count(*) filter(where status='done')::int done24,count(*) filter(where status='failed')::int failed24 from tech_pack_models where created_at>now()-interval '24 hours'`)).rows[0];
  const checks=await runChecks({pool,telemetry,shopifyConfigured,shopifyGraphql,SHOP_CONNECTION_QUERY,APP_SCOPES_QUERY,missingScopes,requiredScopes:SHOPIFY_REQUIRED_SCOPES,techPackProduct,membershipUrl:MEMBERSHIP_URL,aiModel:AI_MODEL,imageConfig,meshConfig,meshStats,studioStats,specChecks:{done24:specChecks.done24,renderFailed24:specChecks.renderFailed24,failed24:specChecks.failed24},cutoutProvider,uploadDir,recentAiFailures:{credit:fail.credit,ourSide:fail.our_side},fresh:Boolean(req.query?.fresh),env:process.env});
  // The store connection above only says Shopify answers. This says whether payments are actually landing in the ledger.
  const payState=(await getSetting('paymentSync'))||{},payStats=await paymentStats().catch(()=>({count:0,totalCents:0,lastDay:0,paidButLocked:0,unlinkedPayers:0})),payVerdict=paymentSyncStatus({configured:shopifyConfigured(),state:payState,stats:payStats,everyMs:PAYMENT_SYNC_EVERY_MS});
  const ago=t=>{if(!t)return 'never';const m=Math.round((Date.now()-new Date(t).getTime())/60000);return m<1?'just now':m<90?`${m} min ago`:m<2880?`${Math.round(m/60)} hours ago`:`${Math.round(m/1440)} days ago`};
  const payCheck={id:'payments',name:'Shopify payments (sync)',group:'integration',status:payVerdict.status,summary:payVerdict.summary,latencyMs:payState.lastMs??null,
    facts:shopifyConfigured()?[['Last successful run',ago(payState.lastOkAt)],['Last run read',`${payState.scanned??0} paid ${payState.scanned===1?'order':'orders'} · ${payState.imported??0} new · ${payState.unlocked??0} ${payState.unlocked===1?'pack':'packs'} unlocked`],['Not matched to a room',String((payState.unmatched||[]).length)],['In the ledger',`${payStats.count} ${payStats.count===1?'payment':'payments'} · $${(payStats.totalCents/100).toLocaleString()}`],['Last 24 hours',`${payStats.lastDay} ${payStats.lastDay===1?'payment':'payments'}`],['Paid but still locked',String(payStats.paidButLocked)],['Payers without a store customer link',String(payStats.unlinkedPayers)],['Store spend last refreshed',ago(payStats.lastSpendRefresh)]]:[]};
  checks.splice(Math.max(1,checks.findIndex(c=>c.id==='shopify')+1),0,payCheck);
  // The parts of the platform that came after the first checks: AI readers, listening sources, sales email, chat, automations, GitHub sync, client stores.
  checks.push(await watch.check().catch(e=>({id:'copywatch',name:'Copy watch (library pulls, exports)',group:'security',status:'warn',summary:`The copy watch could not be read: ${String(e.message).slice(0,120)}`,facts:[]})));
  checks.push(...await coverageChecks({pool,env:process.env,telemetry,getSetting,fresh:Boolean(req.query?.fresh)}).catch(e=>[{id:'coverage',name:'More checks',group:'integration',status:'warn',summary:`The extra checks could not run: ${String(e.message).slice(0,160)}`,facts:[]}]));
  const recentPayments=(await pool.query(`select py.id,py.kind,py.title,py.amount_cents,py.shopify_order_name,py.paid_at,py.source,c.name client_name from payments py join clients c on c.id=py.client_id order by py.paid_at desc limit 8`).catch(()=>({rows:[]}))).rows;
  const events=(await pool.query('select id,at,source,level,message from platform_events order by id desc limit 25').catch(()=>({rows:[]}))).rows;
  const config=[...configChecks({env:process.env,billing,shopifyConfigured,techPackProduct}),...coverageConfig({env:process.env})];
  const body={generatedAt:new Date().toISOString(),overall:overallStatus([...checks,...config.map(c=>({id:'setting',status:c.status}))]),checks,config,
    jobs:telemetry.jobs.map(j=>({...j,health:jobHealth(j)})),telemetry:{since:telemetry.since,uptimeSec:telemetry.uptimeSec,integrations:telemetry.integrations,requests:telemetry.requests,eventLoop:telemetry.eventLoop},events,payments:{recent:recentPayments,unmatched:payState.unmatched||[],lastRunAt:payState.lastRunAt||null,lastOkAt:payState.lastOkAt||null,lastError:payState.lastError||null,runs:payState.runs||0,stats:payStats}};
  const safe=redactSecrets(body);healthCache={at:Date.now(),body:safe};return safe;
});
// the platform map (src/platform-map.js): the parts, links and flows, with live counts from this running service; staff only
app.get('/v1/admin/platform/map',{preHandler:[authenticate,adminOnly]},async()=>{
  const tables=Number((await pool.query(`select count(*)::int n from information_schema.tables where table_schema='public' and table_type='BASE TABLE'`).catch(()=>({rows:[{n:0}]}))).rows[0].n);
  const pages=readdirSync(new URL('./',import.meta.url)).filter(f=>f.endsWith('.html')).length;
  return {nodes:MAP_NODES,edges:MAP_EDGES,flows:MAP_FLOWS,stats:{apiRoutes:apiRoutes.size,pages,tables,jobs:telemetrySnapshot().jobs.length,node:process.version,uptimeSec:Math.round(process.uptime())}};
});
// trace a file found elsewhere back to the export it came from (the reference is inside the file, or in its x-export-ref header)
app.get('/v1/admin/exports/:ref',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{const r=await watch.lookup(req.params.ref);return r?{export:r}:reply.code(404).send({error:'No export has that reference'})});
app.get('/v1/admin/platform/insights',{preHandler:[authenticate,adminOnly]},async req=>platformInsights(pool,{days:req.query?.days,priceCents:TECH_PACK_PRICE_CENTS}));
app.get('/v1/admin/shopify/status',{preHandler:[authenticate,adminOnly]},async()=>{
  const result={configured:shopifyConfigured(),connected:false,techPackProduct:await techPackProductId().catch(()=>''),storeDomain:process.env.SHOPIFY_STORE_DOMAIN||'thefuturebasics.com',
    apiVersion:process.env.SHOPIFY_API_VERSION||'2026-07',authentication:process.env.SHOPIFY_ADMIN_ACCESS_TOKEN?'legacy-token':'client-credentials',
    requiredScopes:['read_products','write_products','read_inventory','read_customers','write_draft_orders','read_draft_orders','read_orders']};
  if(!result.configured)return result;
  try{const data=await shopifyGraphql(SHOP_CONNECTION_QUERY);const out={...result,connected:true,shopName:data.shop.name,myshopifyDomain:data.shop.myshopifyDomain};
    try{const granted=((await shopifyGraphql(APP_SCOPES_QUERY)).currentAppInstallation?.accessScopes||[]).map(x=>x.handle);out.grantedScopes=granted;out.missingScopes=missingScopes(granted,result.requiredScopes)}
    catch(error){out.scopesError=error.message}
    return out}
  catch(error){return {...result,error:error.message}}
});
app.get('/v1/admin/resend/status',{preHandler:[authenticate,adminOnly]},async()=>({
  configured:Boolean(process.env.RESEND_API_KEY&&process.env.AUTH_FROM_EMAIL),
  fromEmail:process.env.AUTH_FROM_EMAIL||null,
  message:process.env.RESEND_API_KEY&&process.env.AUTH_FROM_EMAIL?'Ready for a live sign-in test':'Add RESEND_API_KEY and AUTH_FROM_EMAIL'
}));

function normalizeShopifyProductReference(value){
  const raw=String(value||'').trim();
  if(!raw)return {};
  const gid=raw.match(/^gid:\/\/shopify\/Product\/(\d+)$/i);
  if(gid)return {id:`gid://shopify/Product/${gid[1]}`};
  if(/^\d+$/.test(raw))return {id:`gid://shopify/Product/${raw}`};
  const adminId=raw.match(/\/products\/(\d+)(?:[/?#]|$)/i);
  if(adminId)return {id:`gid://shopify/Product/${adminId[1]}`};
  try{
    const url=new URL(raw),match=url.pathname.match(/\/products\/([^/?#]+)/i);
    if(match)return {handle:decodeURIComponent(match[1])};
  }catch{}
  return {handle:raw.replace(/^\/+|\/+$/g,'')};
}

async function resolveShopifyProduct(productId,handle){
  const primary=normalizeShopifyProductReference(productId),secondary=normalizeShopifyProductReference(handle);
  const id=primary.id||secondary.id;
  if(id){
    const item=(await shopifyGraphql(PRODUCT_IDS_SYNC_QUERY,{ids:[id]})).nodes?.[0];
    if(!item)throw Object.assign(new Error('Shopify product not found. Check the product URL or ID.'),{statusCode:404});
    return item;
  }
  const candidate=secondary.handle||primary.handle;
  if(!candidate)throw Object.assign(new Error('Paste a Shopify admin product URL, numeric product ID, GID, or storefront handle.'),{statusCode:400});
  const normalized=candidate.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
  let item=(await shopifyGraphql(PRODUCT_SYNC_QUERY,{query:`handle:${normalized}`})).products?.nodes?.[0];
  if(!item&&candidate!==normalized)item=(await shopifyGraphql(PRODUCT_SYNC_QUERY,{query:`title:"${candidate.replace(/"/g,'\\\"')}"`})).products?.nodes?.[0];
  if(!item)throw Object.assign(new Error('Shopify product not found. Paste its admin product URL for an exact match.'),{statusCode:404});
  return item;
}

async function hydrateLinkedShopifyProduct(localProductId,item){
  const variants=item.variants?.nodes||[],primary=variants[0]||null,image=item.featuredMedia?.preview?.image||null;
  return (await pool.query(`update products set shopify_product_id=$1,shopify_variant_id=$2,shopify_handle=$3,title=$4,
    shopify_status=$5,shopify_inventory_total=$6,shopify_variants=$7,shopify_synced_at=now(),shopify_image_url=$8,
    shopify_image_alt=$9,shopify_updated_at=$10,description_html=$11,vendor=$12,product_type=$13,
    shopify_publish_error=null,updated_at=now() where id=$14 returning *`,[
    item.id,primary?.id||null,item.handle,item.title,item.status,item.totalInventory,JSON.stringify(variants),
    image?.url||null,image?.altText||item.title,item.updatedAt,item.descriptionHtml||null,item.vendor||null,item.productType||null,
    localProductId
  ])).rows[0];
}

async function repairPendingShopifyLinks(){
  if(!shopifyConfigured())return;
  const rows=(await pool.query(`select id,shopify_product_id,shopify_handle from products
    where shopify_product_id is not null and (shopify_synced_at is null or shopify_product_id not like 'gid://shopify/Product/%')`)).rows;
  for(const row of rows){
    try{await hydrateLinkedShopifyProduct(row.id,await resolveShopifyProduct(row.shopify_product_id,row.shopify_handle))}
    catch(error){app.log.warn({productId:row.id,error:error.message},'Unable to repair Shopify product link')}
  }
}

app.post('/v1/admin/shopify/sync',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const client=(await pool.query('select * from clients where id=$1',[req.body?.clientId])).rows[0];
  if(!client)return reply.code(404).send({error:'Client not found'});
  const project=(await pool.query(`insert into projects(client_id,name,status,milestone) values($1,'General development','active','In progress')
    on conflict(client_id,name) do update set updated_at=now() returning *`,[client.id])).rows[0];
  let customer=null,customerError=null;
  if(!client.shopify_customer_id)await linkShopifyCustomer(client).catch(()=>{});
  if(client.shopify_customer_id){
    try{
      customer=(await shopifyGraphql(CUSTOMER_SYNC_QUERY,{id:client.shopify_customer_id})).customer;
      if(customer)await pool.query(`update clients set contact_name=coalesce(contact_name,$1),contact_email=coalesce(contact_email,$2),
        contact_phone=coalesce(contact_phone,$3),total_spent_cents=$4,shopify_order_count=$5,shopify_currency=$6,
        shopify_default_address=$7,shopify_synced_at=now() where id=$8`,[
        customer.displayName||[customer.firstName,customer.lastName].filter(Boolean).join(' ')||null,
        customer.defaultEmailAddress?.emailAddress||null,customer.defaultPhoneNumber?.phoneNumber||null,
        Math.round(Number(customer.amountSpent?.amount||0)*100),Number(customer.numberOfOrders||0),customer.amountSpent?.currencyCode||'USD',
        customer.defaultAddress?JSON.stringify(customer.defaultAddress):null,client.id]);
    }catch(error){customerError=error.message}
  }
  const query=String(req.body?.query||`tag:${client.slug}`);
  const linkedIds=(await pool.query('select shopify_product_id from products where client_id=$1 and shopify_product_id is not null',[client.id])).rows.map(x=>x.shopify_product_id);
  const [searched,linked]=await Promise.all([
    shopifyGraphql(PRODUCT_SYNC_QUERY,{query}),
    linkedIds.length?shopifyGraphql(PRODUCT_IDS_SYNC_QUERY,{ids:linkedIds}):Promise.resolve({nodes:[]})
  ]);
  const items=[...(searched.products.nodes||[]),...(linked.nodes||[])].filter(Boolean);
  const data={products:{nodes:[...new Map(items.map(item=>[item.id,item])).values()]}};
  const synced=[];
  for(const item of data.products.nodes){
    const variants=item.variants.nodes||[],primary=variants[0]||null;
    const image=item.featuredMedia?.preview?.image||null;
    const product=(await pool.query(`insert into products(client_id,project_id,shopify_product_id,shopify_variant_id,shopify_handle,title,shopify_status,shopify_inventory_total,shopify_variants,shopify_synced_at,shopify_image_url,shopify_image_alt,shopify_updated_at,description_html,vendor,product_type)
      values($1,$2,$3,$4,$5,$6,$7,$8,$9,now(),$10,$11,$12,$13,$14,$15) on conflict(client_id,shopify_handle) do update set shopify_product_id=excluded.shopify_product_id,
      shopify_variant_id=excluded.shopify_variant_id,title=excluded.title,shopify_status=excluded.shopify_status,shopify_inventory_total=excluded.shopify_inventory_total,
      shopify_variants=excluded.shopify_variants,shopify_image_url=excluded.shopify_image_url,shopify_image_alt=excluded.shopify_image_alt,
      shopify_updated_at=excluded.shopify_updated_at,description_html=excluded.description_html,vendor=excluded.vendor,product_type=excluded.product_type,
      project_id=coalesce(products.project_id,excluded.project_id),shopify_synced_at=now(),updated_at=now() returning *`,
      [client.id,project.id,item.id,primary?.id||null,item.handle,item.title,item.status,item.totalInventory,JSON.stringify(variants),image?.url||null,image?.altText||item.title,item.updatedAt,item.descriptionHtml||null,item.vendor||null,item.productType||null])).rows[0];
    await pool.query(`insert into milestones(product_id,name,status,sort_order) select $1,name,case when n=1 then 'current' else 'upcoming' end,n
      from(values(1,'Brief'),(2,'Concept'),(3,'Development'),(4,'Sample'),(5,'Approval'),(6,'Production'),(7,'Quality'),(8,'Delivery'))m(n,name)
      where not exists(select 1 from milestones where product_id=$1)`,[product.id]);
    synced.push({id:product.id,title:product.title,inventory:product.shopify_inventory_total,variants:variants.length});
  }
  return {query,count:synced.length,products:synced,customerSynced:Boolean(customer),customerError,syncedAt:new Date().toISOString()};
});
app.post('/v1/admin/clients',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const {name,slug,emailDomains=[],allowedEmails=[],contactName,contactEmail,contactPhone,websiteUrl,notes,shopifyCustomerId,techPackComped}=req.body||{};if(!name||!slug)return reply.code(400).send({error:'name and slug required'});
  const domains=await validateClientDomains(emailDomains);
  // one person, one room: an address that already signs in to a room is not quietly given a second, which their hub would never open
  if(req.body?.force!==true){for(const email of normalizeEmails([...(Array.isArray(allowedEmails)?allowedEmails:[]),contactEmail].filter(Boolean))){
    const room=await clientForEmail(email);if(room)return reply.code(409).send({error:`${email} already signs in to ${room.name}`,email,existing:{id:room.id,name:room.name}})}}
  const client=(await pool.query(`insert into clients(name,slug,email_domains,allowed_emails,contact_name,contact_email,contact_phone,website_url,notes,shopify_customer_id,tech_pack_comped)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning *`,[name,slug,domains,normalizeEmails(allowedEmails),contactName||null,contactEmail||null,contactPhone||null,websiteUrl||null,notes||null,shopifyCustomerId||null,techPackComped===true||techPackComped==='true'])).rows[0];
  await pool.query(`insert into projects(client_id,name,status,milestone) values($1,'General development','active','In progress') on conflict(client_id,name) do nothing`,[client.id]);
  return client;
});
// A product in a client's room, with its milestones, and a tech pack drafted from the reference photos or the brief. Shared by the console and the Design Lab.
async function createClientProduct({clientId,projectId=null,title,handle=null,shopifyProductId=null,descriptionHtml=null,vendor=null,productType=null,templateSuffix=null,referencePhotos=[],actorId=null}){
  let p=(await pool.query(`insert into products(client_id,project_id,title,shopify_handle,shopify_product_id,description_html,vendor,product_type,template_suffix)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9) returning *`,[clientId,projectId||null,title,handle||null,shopifyProductId||null,descriptionHtml||null,vendor||null,productType||null,templateSuffix||null])).rows[0];
  await pool.query(`insert into milestones(product_id,name,status,sort_order) select $1,name,case when n=1 then 'current' else 'upcoming' end,n
    from(values(1,'Brief'),(2,'Concept'),(3,'Development'),(4,'Sample'),(5,'Approval'),(6,'Production'),(7,'Quality'),(8,'Delivery'))m(n,name)`,[p.id]);
  await flow(p.id,'product-created',{owner:'future-basics',actorId});
  if((shopifyProductId||handle)&&shopifyConfigured()){try{p=await hydrateLinkedShopifyProduct(p.id,await resolveShopifyProduct(shopifyProductId||null,handle||null))||p}catch(e){app.log.warn({err:e.message,productId:p.id},'linked Shopify product not hydrated at creation')}}
  const autoDraft=await autoDraftProduct(p,{photos:referencePhotos,actorId,reason:'created'}).catch(e=>{app.log.warn({err:e.message,productId:p.id},'auto draft failed');return {ai:'error'}});
  return {...p,autoDraft};
}
app.post('/v1/admin/clients/:id/products',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const {title,handle,shopifyProductId,descriptionHtml,vendor,productType,templateSuffix,projectId}=req.body||{};if(!title)return reply.code(400).send({error:'title required'});
  const prepRef=await preparePhotos(req.body?.referencePhotos);if(prepRef.bad)return reply.code(400).send({error:`Reference photo ${prepRef.bad} could not be opened — re-save it as a JPG or PNG`});
  const referencePhotos=prepRef.photos;
  const client=(await pool.query(`select id from clients where id=$1 and archived_at is null and status not in ('archive','archived')`,[req.params.id])).rows[0];
  if(!client)return reply.code(404).send({error:'Active client room not found'});
  const project=projectId?(await pool.query(`select id from projects where id=$1 and client_id=$2
    and archived_at is null and status not in ('archive','archived')`,[projectId,req.params.id])).rows[0]:null;
  if(projectId&&!project)return reply.code(400).send({error:'Select a valid project'});
  return createClientProduct({clientId:req.params.id,projectId:project?.id||null,title,handle,shopifyProductId,descriptionHtml,vendor,productType,templateSuffix,referencePhotos,actorId:req.auth.sub});
});
// A photo added to a product after it was made (the "+ Add photo" tile on a product's card in the console, shown while the card has no
// picture). It becomes the front view of the product's tech pack, which is where the card's picture comes from when there is no Shopify image.
//   no tech pack yet: as when a product is made with a photo, the pack is started from it and the assistant drafts it (when the assistant is on)
//   a tech pack already there (drafted from the brief, made by hand, a client's): the photo goes on its front view and nothing else changes,
//   so nobody's work is drafted over. A published pack shows the photo on the card once its next version is published (shown: false).
app.post('/v1/admin/products/:id/photo',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const p=/^[0-9a-f-]{36}$/i.test(String(req.params.id||''))?(await pool.query('select * from products where id=$1',[req.params.id])).rows[0]:null;
  if(!p)return reply.code(404).send({error:'Product not found'});
  const prep=await preparePhotos([req.body?.image]);
  if(prep.bad||!prep.photos.length)return reply.code(400).send({error:'That picture could not be opened — re-save it as a JPG or PNG'});
  const photo=prep.photos[0],sketch={id:`photo-${Date.now().toString(36)}-1`,view:'front',label:'Reference photo',image:photo,garmentWidthIn:null,callouts:[]};
  let pack=(await pool.query('select * from tech_packs where product_id=$1',[p.id])).rows[0],drafting=false;
  if(!pack){
    const d=await autoDraftProduct(p,{photos:[photo],actorId:req.auth.sub,reason:'photo-added'}).catch(e=>{app.log.warn({err:e.message,productId:p.id},'draft from an added photo failed');return {ai:'error'}});
    drafting=d.ai==='pending';
    pack=(await pool.query('select * from tech_packs where product_id=$1',[p.id])).rows[0];
    // the assistant is off (or could not start): the pack is started from the photo all the same, to be filled in by hand
    if(!pack)pack=(await pool.query(`insert into tech_packs(product_id,client_id,status,data,created_by,initiated_by,source,billing) values($1,$2,'draft',$3,$4,'brand','photo','admin') returning *`,[p.id,p.client_id,normalizeTechPack({...seedTechPack({product:p}),sketches:[sketch]}),req.auth.sub])).rows[0];
  }else{
    const data=normalizeTechPack(pack.data);
    if(data.sketches[0]&&!data.sketches[0].image)data.sketches[0]={...data.sketches[0],image:photo};else data.sketches=[sketch,...data.sketches].slice(0,12);
    pack=(await pool.query('update tech_packs set data=$2,updated_at=now() where id=$1 returning *',[pack.id,data])).rows[0];
  }
  if(!drafting)await pool.query(`insert into activities(client_id,product_id,actor_id,type,summary,metadata) values($1,$2,$3,'tech-pack',$4,$5)`,[p.client_id,p.id,req.auth.sub,`Photo added to ${p.title}`,{techPackId:pack.id,photoAdded:true}]).catch(()=>{});
  return {ok:true,techPackId:pack.id,drafting,shown:!pack.published_data};
});
// A product's card photo ("Change photo" on the picture of its card in the console). It is shown for the product in the console and the client's
// room ahead of its Shopify image and its tech pack's picture, and changes neither: the store keeps its image, the pack keeps its views. It shows
// at once, published pack or not. Remove takes it away and the card goes back to the Shopify image or the pack's picture (or the "+ Add photo" tile).
app.post('/v1/admin/products/:id/card-photo',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const p=/^[0-9a-f-]{36}$/i.test(String(req.params.id||''))?(await pool.query('select id,client_id,title from products where id=$1',[req.params.id])).rows[0]:null;
  if(!p)return reply.code(404).send({error:'Product not found'});
  const prep=await preparePhotos([req.body?.image]);
  if(prep.bad||!prep.photos.length)return reply.code(400).send({error:'That picture could not be opened — re-save it as a JPG or PNG'});
  let jpg;try{jpg=await sharp(Buffer.from(PHOTO_RE.exec(prep.photos[0])[2].replace(/\s/g,''),'base64')).rotate().resize({width:1600,height:1600,fit:'inside',withoutEnlargement:true}).flatten({background:'#ffffff'}).jpeg({quality:86}).toBuffer()}
  catch{return reply.code(400).send({error:'That picture could not be opened — re-save it as a JPG or PNG'})}
  const row=(await pool.query(`insert into product_card_photos(product_id,image,updated_by) values($1,$2,$3) on conflict(product_id) do update set image=excluded.image,updated_by=excluded.updated_by,updated_at=clock_timestamp() returning updated_at`,[p.id,jpg,req.auth.sub])).rows[0];
  await pool.query(`insert into activities(client_id,product_id,actor_id,type,summary,metadata) values($1,$2,$3,'product',$4,$5)`,[p.client_id,p.id,req.auth.sub,`Card photo changed on ${p.title}`,{cardPhoto:true}]).catch(()=>{});
  return {ok:true,photoUrl:cardPhotoUrl(p.id,row.updated_at)};
});
app.delete('/v1/admin/products/:id/card-photo',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const p=/^[0-9a-f-]{36}$/i.test(String(req.params.id||''))?(await pool.query('select id,client_id,title from products where id=$1',[req.params.id])).rows[0]:null;
  if(!p)return reply.code(404).send({error:'Product not found'});
  const gone=(await pool.query('delete from product_card_photos where product_id=$1',[p.id])).rowCount;
  if(gone)await pool.query(`insert into activities(client_id,product_id,actor_id,type,summary,metadata) values($1,$2,$3,'product',$4,$5)`,[p.client_id,p.id,req.auth.sub,`Card photo removed from ${p.title}`,{cardPhoto:false}]).catch(()=>{});
  return {ok:true,removed:gone>0};
});
app.get('/cp/:id/:sig',async(req,reply)=>{
  const id=String(req.params.id),sig=String(req.params.sig).replace(/\.jpe?g$/i,'');
  if(!/^[0-9a-f-]{36}$/i.test(id)||sig!==cardPhotoSig(id))return reply.code(404).send({error:'Not found'});
  const row=(await pool.query('select image from product_card_photos where product_id=$1',[id])).rows[0];
  if(!row)return reply.code(404).send({error:'No photo'});
  // each photo has its own address (?v=), so the browser can keep a copy; a removed or changed photo is asked for under a new one. A client's product: never kept by the CDN
  return reply.header('cache-control','private, max-age=86400').type('image/jpeg').send(row.image);
});
// The Design Lab's artwork (the logo, the woven label, each graphic) goes into the new product's tech pack as artwork, where the Art tab shows it. → how many files were added
// A product made from a Design Lab concept always gets a pack to carry its artwork and flats, even while the assistant is off (it would otherwise
// make none, and the files would be lost)
async function labPack(productId){
  let pack=(await pool.query('select id,data from tech_packs where product_id=$1',[productId])).rows[0];if(pack)return pack;
  const p=(await pool.query('select id,client_id,title,product_type,description_html from products where id=$1',[productId])).rows[0];if(!p)return null;
  return (await pool.query(`insert into tech_packs(product_id,client_id,status,data,initiated_by,source,billing) values($1,$2,'draft',$3,'brand','brief','admin') on conflict(product_id) do update set updated_at=now() returning id,data`,[p.id,p.client_id,normalizeTechPack(seedTechPack({product:p}))])).rows[0];
}
// files from the Lab replace the ones of the same name sent before (flats sent again after a change), so the pack never fills with copies
const labArtworkInto=(data,items)=>{const names=new Set(items.map(i=>i.name)),kept=data.artwork.filter(a=>!(a.note==='From the Design Lab'&&names.has(a.name))),have=new Set(kept.map(a=>a.image));
  const add=items.filter(i=>i.image&&!have.has(i.image)).map((i,n)=>({id:`art-lab-${Date.now().toString(36)}${n}`,name:i.name,image:i.image,source:'lab',note:'From the Design Lab',libraryArt:i.libraryArt||'',pantones:Array.isArray(i.pantones)?i.pantones:[],placements:[]}));
  data.artwork=[...add,...kept].slice(0,12);return add.length;};
// each Lab picture's colours, measured and matched to Pantone C, so the pack's artwork shows them as an upload's does
const withPantones=async items=>Promise.all((items||[]).map(async i=>{if(i.pantones||!/^data:image\/png;base64,/.test(i.image||''))return i;try{return {...i,pantones:(await artColours(Buffer.from(i.image.split(',')[1],'base64'))).map(({hex,name,code})=>({hex,name,code}))}}catch{return i}}));
async function attachLabArtwork(productId,items){
  if(!items?.length)return 0;const pack=await labPack(productId);if(!pack)return 0;
  const data=normalizeTechPack(pack.data),n=labArtworkInto(data,await withPantones(items));if(!n)return 0;
  await pool.query('update tech_packs set data=$2,updated_at=now() where id=$1',[pack.id,data]);return n;
}
// the flats handed to the pack (src/lab-handoff.js): files, sketches, measurements, construction, materials, colour and the plan's numbers
// The Design Studio's picture of a product (a concept linked to it, src/lab-studio-routes.js) put first in its tech pack's renderings, in the draft
async function studioPictureToPack(productId,jpeg,name){
  const pack=await labPack(productId);if(!pack)return null;const data=normalizeTechPack(pack.data||{});
  const image=`data:image/jpeg;base64,${(await sharp(jpeg).resize({width:1600,height:1600,fit:'inside',withoutEnlargement:true}).jpeg({quality:84}).toBuffer()).toString('base64')}`;
  data.renderings=[{id:'lab-studio',name:'Design Studio picture',note:`Drawn in the Design Studio${name?` (${String(name).slice(0,80)})`:''}`,image},...(data.renderings||[]).filter(r=>r?.id!=='lab-studio')].slice(0,6);
  await pool.query('update tech_packs set data=$2,updated_at=now() where id=$1',[pack.id,data]);return {packId:pack.id};
}
// It writes the pack's draft only (tech_packs.data): a published version is its own copy and is not touched. The design is laid into the pack
// as it stands at that moment, under a lock on its row, because this now runs by itself after design saves (src/lab-pack-sync.js) while the
// pack may be open in its editor or being drafted: read early and written late, it put back a draft from before someone else's save.
// `by` is who made the design change, so an editor left open on the pack by someone else is told it changed (the stale check on its save).
async function applyLabHandoff(productId,{files,lab},{by=null}={}){
  const pack=await labPack(productId);if(!pack)return null;
  const art=await withPantones((files||[]).filter(f=>!/^(Spec sheet|Technical flat)/.test(f.name))).then(a=>[...a,...(files||[]).filter(f=>/^(Spec sheet|Technical flat)/.test(f.name))]); // the slow part, before the lock
  const db=await pool.connect();
  try{
    await db.query('begin');
    const live=(await db.query('select data from tech_packs where id=$1 for update',[pack.id])).rows[0];if(!live){await db.query('rollback');return null}
    const data=normalizeTechPack(labHandoff(normalizeTechPack(live.data),lab)),n=labArtworkInto(data,art);
    if(by)await db.query('update tech_packs set data=$2,updated_at=now(),updated_by=$3 where id=$1',[pack.id,data,by]);
    else await db.query('update tech_packs set data=$2,updated_at=now() where id=$1',[pack.id,data]);
    await db.query('commit');
    return {files:n,pom:data.pom.filter(r=>r.how==='From the flats').length,construction:data.construction.filter(r=>r.area.startsWith('Flats · ')).length,sketches:data.sketches.filter(x=>x.id.startsWith('lab-flat-')).length};
  }catch(e){await db.query('rollback').catch(()=>{});throw e}
  finally{db.release()}
}
app.patch('/v1/admin/products/:id',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const {stage,riskLevel,owner,targetDate,shopifyProductId,shopifyHandle,descriptionHtml,vendor,productType,templateSuffix}=req.body||{};
  let p=(await pool.query(`update products set current_stage=coalesce($1,current_stage),risk_level=coalesce($2,risk_level),
    owner=coalesce($3,owner),target_date=coalesce($4,target_date),shopify_product_id=coalesce($5,shopify_product_id),
    shopify_handle=coalesce($6,shopify_handle),description_html=coalesce($7,description_html),vendor=coalesce($8,vendor),
    product_type=coalesce($9,product_type),template_suffix=coalesce($10,template_suffix),
    completed_at=case when $1::text is not null and $1::text<>'delivered' then null else completed_at end,updated_at=now() where id=$11 returning *`,
    [stage||null,riskLevel||null,owner||null,targetDate||null,shopifyProductId||null,shopifyHandle||null,descriptionHtml||null,vendor||null,productType||null,templateSuffix||null,req.params.id])).rows[0];
  if(!p)return reply.code(404).send({error:'Product not found'});
  if(shopifyProductId||shopifyHandle)p=await hydrateLinkedShopifyProduct(p.id,await resolveShopifyProduct(shopifyProductId||p.shopify_product_id,shopifyHandle||p.shopify_handle));
  return p;
});

// Mark a product complete: the whole job is done. Every milestone closes, the client is told, and it leaves every working queue (and the client's "waiting on you")
// until someone reopens it. A project whose live products are all complete completes with them.
app.post('/v1/admin/products/:id/complete',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const {note,notifyClient=true}=req.body||{};
  const p=(await pool.query('select id,client_id,project_id,title,completed_at from products where id=$1',[req.params.id])).rows[0];
  if(!p)return reply.code(404).send({error:'Product not found'});
  if(p.completed_at)return reply.code(409).send({error:'This product is already complete'});
  const cleanNote=String(note||'').trim().slice(0,500)||null;
  await applyFlow(pool,p.id,'delivered',{actorId:req.auth.sub,note:cleanNote});
  await pool.query('update products set completed_at=coalesce(completed_at,now()),completed_by=$2 where id=$1',[p.id,req.auth.sub]);
  await pool.query(`insert into notifications(client_id,type,title,entity_type,entity_id) values($1,'product-complete',$2,'product',$3)`,[p.client_id,`${p.title} is complete`,p.id]);
  if(notifyClient!==false)await notifyClientContact(p.client_id,{subject:`${p.title} is complete`,title:'Your product is complete',
    body:`<p><strong>${emailEscape(p.title)}</strong> is complete. Everything for this product is finished and it is filed in your hub for reference.</p>${cleanNote?`<p>${emailEscape(cleanNote)}</p>`:''}${hubButton(`${clientHubUrl}/`,'Open your hub')}`});
  return (await pool.query('select * from products where id=$1',[p.id])).rows[0];
});
// Reopen a completed product: it goes back to Delivery with Future Basics, and returns to the queues and the client's list.
app.post('/v1/admin/products/:id/reopen',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const p=(await pool.query('select id,completed_at from products where id=$1',[req.params.id])).rows[0];
  if(!p)return reply.code(404).send({error:'Product not found'});
  if(!p.completed_at)return reply.code(409).send({error:'This product is not complete'});
  await applyFlow(pool,p.id,'reopened',{actorId:req.auth.sub,note:String(req.body?.note||'').trim().slice(0,500)||null});
  return (await pool.query('select * from products where id=$1',[p.id])).rows[0];
});

const moneyMetafield = cents => JSON.stringify({amount:(Number(cents)/100).toFixed(2),currency_code:'USD'});
const metafield = (key,value,type) => value===null||value===undefined||value===''?null:{namespace:'product_dev',key,value:String(value),type};
const buildProductMetafields = row => [
  metafield('internal_unit_cost',row.unit_cost_cents==null?null:moneyMetafield(row.unit_cost_cents),'money'),
  metafield('wholesale',row.wholesale_cents==null?null:moneyMetafield(row.wholesale_cents),'money'),
  metafield('srp',row.srp_cents==null?null:moneyMetafield(row.srp_cents),'money'),
  metafield('pricing_tiers',Array.isArray(row.pricing_tiers)&&row.pricing_tiers.length?JSON.stringify(row.pricing_tiers.map(({unit_cost_cents,...tier})=>tier)):null,'json'),
  metafield('internal_pricing_tiers',Array.isArray(row.pricing_tiers)&&row.pricing_tiers.length?JSON.stringify(row.pricing_tiers):null,'json'),
  metafield('material',row.material,'single_line_text_field'),
  metafield('decoration',row.decoration_method||row.brief_decoration,'single_line_text_field'),
  metafield('moq',row.moq,'number_integer'),
  metafield('lead_time',row.lead_time_days?`${row.lead_time_days} days`:null,'single_line_text_field'),
  metafield('colorway',(row.colorways||[]).join(', '),'single_line_text_field'),
  metafield('dimensions',row.artwork_width_in&&row.artwork_height_in?`${row.artwork_width_in} × ${row.artwork_height_in} in`:null,'single_line_text_field'),
  metafield('notes',row.config_notes||row.brief_notes,'multi_line_text_field'),
  metafield('client_name',row.client_name,'single_line_text_field'),
  metafield('client_access_tag',row.client_slug,'single_line_text_field'),
  metafield('development_status',row.configuration_status||row.current_stage,'single_line_text_field'),
  metafield('construction',row.construction,'multi_line_text_field'),
  metafield('packaging',row.config_packaging||row.brief_packaging,'multi_line_text_field'),
  metafield('fulfillment',row.config_fulfillment||row.brief_fulfillment,'multi_line_text_field'),
  metafield('sample_required',row.sample_required==null?null:String(row.sample_required),'boolean'),
  metafield('target_delivery',row.delivery_date||row.target_date,'date')
].filter(Boolean);

app.post('/v1/admin/products/:id/publish-shopify',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const row=(await pool.query(`select p.*,c.name client_name,c.slug client_slug,
      pc.material,pc.construction,pc.decoration_method,pc.artwork_width_in,pc.artwork_height_in,pc.colorways,
      pc.moq,pc.sample_required,pc.lead_time_days,pc.notes config_notes,pc.status configuration_status,
      pc.packaging config_packaging,pc.fulfillment config_fulfillment,
      pb.decoration brief_decoration,pb.notes brief_notes,pb.packaging brief_packaging,pb.fulfillment brief_fulfillment,pb.delivery_date,
      pt.unit_cost_cents,pt.wholesale_cents,pt.srp_cents,
      (select coalesce(jsonb_agg(jsonb_build_object('minimum_quantity',tier.min_quantity,'maximum_quantity',tier.max_quantity,
        'unit_cost_cents',tier.unit_cost_cents,'wholesale_cents',tier.wholesale_cents,'duties_cents',tier.duties_cents,'srp_cents',tier.srp_cents,
        'lead_time_days',tier.lead_time_days) order by tier.min_quantity),'[]'::jsonb) from price_tiers tier where tier.product_id=p.id) pricing_tiers
    from products p join clients c on c.id=p.client_id
    left join product_configurations pc on pc.product_id=p.id
    left join product_briefs pb on pb.product_id=p.id
    left join lateral (select unit_cost_cents,wholesale_cents,srp_cents from price_tiers where product_id=p.id order by min_quantity limit 1) pt on true
    where p.id=$1`,[req.params.id])).rows[0];
  if(!row)return reply.code(404).send({error:'Product not found'});
  const base={title:row.title,metafields:buildProductMetafields(row)};
  if(row.shopify_handle)base.handle=row.shopify_handle;
  if(row.description_html)base.descriptionHtml=row.description_html;
  if(row.vendor)base.vendor=row.vendor;
  if(row.product_type)base.productType=row.product_type;
  if(row.template_suffix)base.templateSuffix=row.template_suffix;
  let payload,created=false;
  try{
    if(row.shopify_product_id){
      payload=requireNoUserErrors((await shopifyGraphql(PRODUCT_UPDATE,{product:{...base,id:row.shopify_product_id,redirectNewHandle:true}})).productUpdate);
    }else{
      payload=requireNoUserErrors((await shopifyGraphql(PRODUCT_CREATE,{product:{...base,status:'DRAFT',tags:[row.client_slug,'client-product']}})).productCreate);created=true;
    }
    const product=payload.product,primary=product.variants?.nodes?.[0]||null;
    const updated=(await pool.query(`update products set shopify_product_id=$1,shopify_variant_id=coalesce($2,shopify_variant_id),
      shopify_handle=$3,shopify_status=$4,shopify_inventory_total=$5,shopify_synced_at=now(),shopify_published_at=now(),
      shopify_publish_error=null,source_of_truth='shopify',updated_at=now() where id=$6 returning *`,
      [product.id,primary?.id||null,product.handle,product.status,product.totalInventory,req.params.id])).rows[0];
    return {created,product:updated,metafieldsWritten:base.metafields.length,shopifyAdminUrl:`https://admin.shopify.com/store/${(process.env.SHOPIFY_STORE_DOMAIN||'').split('.')[0]}/products/${product.id.split('/').pop()}`};
  }catch(error){
    await pool.query('update products set shopify_publish_error=$1,updated_at=now() where id=$2',[error.message,req.params.id]);throw error;
  }
});
app.post('/v1/admin/products/:id/rush',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const enabled=req.body?.enabled===true,reason=String(req.body?.reason||'').trim();
  if(enabled&&!reason)return reply.code(400).send({error:'A rush reason is required'});
  const client=await pool.connect();
  try{
    await client.query('begin');
    const product=(await client.query('select * from products where id=$1 for update',[req.params.id])).rows[0];
    if(!product){await client.query('rollback');return reply.code(404).send({error:'Product not found'})}
    if(enabled){
      const sample=(await client.query(`select * from milestones where product_id=$1 and lower(name)='sample' for update`,[product.id])).rows[0];
      if(!sample){await client.query('rollback');return reply.code(409).send({error:'This workflow does not have a Sample gate'})}
      if(sample.status==='complete'){await client.query('rollback');return reply.code(409).send({error:'Sampling is already complete and cannot be skipped'})}
      const production=(await client.query('select id from production_runs where product_id=$1 limit 1',[product.id])).rows[0];
      if(production){await client.query('rollback');return reply.code(409).send({error:'Production has already started'})}
      await client.query(`update milestones set status='complete',completed_at=coalesce(completed_at,now())
        where product_id=$1 and sort_order<(select sort_order from milestones where id=$2) and status<>'complete'`,[product.id,sample.id]);
      await client.query(`update milestones set status='skipped',completed_at=now() where id=$1`,[sample.id]);
      await client.query(`update milestones set status='current',completed_at=null where product_id=$1 and lower(name)='approval' and status<>'complete'`,[product.id]);
      await client.query(`update products set rush_mode=true,rush_reason=$2,rush_activated_at=now(),rush_activated_by=$3,
        current_stage='approval',risk_level='attention',updated_at=now() where id=$1`,[product.id,reason,req.auth.sub]);
      await client.query(`insert into activities(client_id,product_id,actor_id,type,summary,metadata) values($1,$2,$3,'rush',$4,$5)`,
        [product.client_id,product.id,req.auth.sub,`Rush activated — Sample skipped: ${reason}`,JSON.stringify({enabled:true,reason})]);
      await client.query(`insert into notifications(client_id,type,title,entity_type,entity_id) values($1,'rush','Rush workflow activated — sampling waived','product',$2)`,[product.client_id,product.id]);
    }else{
      if(!product.rush_mode){await client.query('rollback');return reply.code(409).send({error:'Rush is not active for this product'})}
      const downstream=(await client.query(`select
        exists(select 1 from approvals where product_id=$1 and status in ('pending','approved')) approval_started,
        exists(select 1 from production_runs where product_id=$1) production`,[product.id])).rows[0];
      if(downstream.approval_started||downstream.production){await client.query('rollback');return reply.code(409).send({error:'Rush cannot be reversed after approval or production has begun'})}
      await client.query(`update milestones set status='upcoming',completed_at=null where product_id=$1 and lower(name) in ('sample','approval')`,[product.id]);
      await client.query(`update milestones set status='current',completed_at=null where product_id=$1 and lower(name)='development'`,[product.id]);
      await client.query(`update products set rush_mode=false,rush_reason=null,rush_activated_at=null,rush_activated_by=null,
        current_stage='development',risk_level='on-track',updated_at=now() where id=$1`,[product.id]);
      await client.query(`insert into activities(client_id,product_id,actor_id,type,summary,metadata) values($1,$2,$3,'rush',$4,$5)`,
        [product.client_id,product.id,req.auth.sub,'Rush removed — Sample gate restored',JSON.stringify({enabled:false})]);
      await client.query(`insert into notifications(client_id,type,title,entity_type,entity_id) values($1,'rush','Rush workflow removed — sampling restored','product',$2)`,[product.client_id,product.id]);
    }
    const updated=(await client.query('select * from products where id=$1',[product.id])).rows[0];
    const milestones=(await client.query('select * from milestones where product_id=$1 order by sort_order',[product.id])).rows;
    await client.query('commit');return {product:updated,milestones};
  }catch(error){await client.query('rollback').catch(()=>{});throw error}finally{client.release()}
});
app.put('/v1/admin/products/:id/brief',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const {objective,audience,targetQuantity,targetBudgetCents,deliveryDate,decoration,packaging,fulfillment,notes,status='draft'}=req.body||{};
  const product=(await pool.query('select id,client_id from products where id=$1',[req.params.id])).rows[0];
  if(!product)return reply.code(404).send({error:'Product not found'});
  const brief=(await pool.query(`insert into product_briefs(product_id,objective,audience,target_quantity,target_budget_cents,delivery_date,decoration,packaging,fulfillment,notes,status)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) on conflict(product_id) do update set objective=excluded.objective,audience=excluded.audience,
    target_quantity=excluded.target_quantity,target_budget_cents=excluded.target_budget_cents,delivery_date=excluded.delivery_date,decoration=excluded.decoration,
    packaging=excluded.packaging,fulfillment=excluded.fulfillment,notes=excluded.notes,status=excluded.status,updated_at=now() returning *`,
    [product.id,objective||null,audience||null,targetQuantity||null,targetBudgetCents||null,deliveryDate||null,decoration||null,packaging||null,fulfillment||null,notes||null,status])).rows[0];
  await pool.query('insert into activities(client_id,product_id,actor_id,type,summary) values($1,$2,$3,$4,$5)',[product.client_id,product.id,req.auth.sub,'brief','Updated product brief']);
  const full=(await pool.query('select * from products where id=$1',[product.id])).rows[0];
  const autoDraft=await autoDraftProduct(full,{actorId:req.auth.sub,reason:'brief'}).catch(e=>{app.log.warn({err:e.message,productId:product.id},'auto draft failed');return {ai:'error'}});
  return {...brief,autoDraft};
});
app.get('/v1/admin/clients/:id',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const client=(await pool.query('select * from clients where id=$1',[req.params.id])).rows[0];
  if(!client)return reply.code(404).send({error:'Client not found'});
  if(UUID_RE.test(String(req.auth?.sub||'')))pool.query('insert into staff_room_opens(user_id,client_id,opened_at) values($1,$2,now()) on conflict (user_id,client_id) do update set opened_at=now()',[req.auth.sub,client.id]).catch(()=>{});
  const payments=(await pool.query(`select py.id,py.kind,py.title,py.amount_cents,py.currency,py.shopify_order_id,py.shopify_order_name,py.paid_at,py.source,py.product_id,py.project_id,py.deal_id from payments py where py.client_id=$1 order by py.paid_at desc limit 25`,[client.id])).rows;
  // a store order matched in Money to the deal it paid counts on that deal's project (src/deal-money.js), read before the Money payments join the list
  const matchedOrders=(await pool.query(`select py.id,py.amount_cents,py.currency,py.shopify_order_id,py.shopify_order_name,py.paid_at,py.project_id from payments py where py.client_id=$1 and py.project_id is not null order by py.paid_at desc limit 100`,[client.id]).catch(()=>({rows:[]}))).rows;
  // and what the room paid on Money invoices (an agreement's deposit through Stripe, a payment recorded by hand): one list, newest first
  const moneyInvoices=await roomMoneyInvoices(pool,client.id).catch(e=>{app.log.warn({err:e.message},'room money invoices not read');return []});
  payments.push(...await roomMoneyPayments(pool,client.id).catch(()=>[]));payments.sort((a,b)=>new Date(b.paid_at)-new Date(a.paid_at));
  const [projects,projectMessages,projectFiles,clientAssetUploads,products,requests,invoices,users,quotes,suppliers,productionRuns,qcInspections,shipments,assets,assetVersions,comments,configurations,priceTiers]=await Promise.all([
    pool.query(`select pr.*,(select count(*)::int from products p where p.project_id=pr.id) product_count,
      (select max(created_at) from project_messages pm where pm.project_id=pr.id) last_message_at,${SW_BUILD_STAFF_JSON} build
      from projects pr where pr.client_id=$1 order by pr.updated_at desc,pr.name`,[client.id]),
    pool.query(`select pm.*,coalesce(u.name,u.email,case when pm.author_role='admin' then 'Future Basics' else c.name end) author_name
      from project_messages pm left join users u on u.id=pm.author_id join clients c on c.id=pm.client_id
      where pm.client_id=$1 order by pm.created_at`,[client.id]),
    pool.query(`select pf.*,coalesce(u.name,u.email,case when pf.uploader_role='admin' then 'Future Basics' else c.name end) uploader_name
      from project_files pf left join users u on u.id=pf.uploader_id join clients c on c.id=pf.client_id
      where pf.client_id=$1 order by pf.created_at desc`,[client.id]),
    pool.query(`select av.id,av.original_name,av.mime_type,av.size_bytes,av.created_at,a.name asset_name,a.kind,p.project_id,p.title product_title,
      coalesce(u.name,u.email,c.name) uploader_name
      from asset_versions av join assets a on a.id=av.asset_id join products p on p.id=a.product_id
      left join users u on u.id=av.uploader_id join clients c on c.id=p.client_id
      where p.client_id=$1 and coalesce(u.role,'client')<>'admin' order by av.created_at desc`,[client.id]),
    pool.query(`select p.*,to_jsonb(b) brief,${HAS_RENDERING_SQL},
      (select json_build_object('version',tp.version,'status',tp.status,'published_at',tp.published_at,'updated_at',tp.updated_at,'initiated_by',tp.initiated_by,'submitted_at',tp.submitted_at,'source',tp.source,'followup_sent_at',tp.followup_sent_at,'ai_status',tp.ai_status,'client_signed',(tp.verification->'clientSign'->>'name') is not null,'brand_signed',(tp.verification->'brandSign'->>'name') is not null,'factory_signed',(tp.verification->'factorySign'->>'name') is not null,'locked_at',tp.locked_at,'quote_waiting',exists(select 1 from tech_pack_shares qs where qs.tech_pack_id=tp.id and qs.assigned and qs.kind='quote' and qs.revoked_at is null and qs.waived_at is null and (qs.expires_at is null or qs.expires_at>now()) and not exists(select 1 from factory_quotes fq where fq.share_id=qs.id))) from tech_packs tp where tp.product_id=p.id) tech_pack,
      (select to_jsonb(pc) from product_configurations pc where pc.product_id=p.id) configuration,
      coalesce((select json_agg(json_build_object('min_quantity',pt.min_quantity,'max_quantity',pt.max_quantity,
        'unit_cost_cents',pt.unit_cost_cents,'wholesale_cents',pt.wholesale_cents,'duties_cents',pt.duties_cents,'srp_cents',pt.srp_cents,
        'setup_cents',pt.setup_cents,'freight_cents',pt.freight_cents,'lead_time_days',pt.lead_time_days) order by pt.min_quantity)
        from price_tiers pt where pt.product_id=p.id),'[]') price_tiers,
      coalesce(json_agg(m order by m.sort_order)filter(where m.id is not null),'[]') milestones
      from products p left join product_briefs b on b.product_id=p.id left join milestones m on m.product_id=p.id
      where p.client_id=$1 group by p.id,b.product_id order by p.updated_at desc`,[client.id]),
    pool.query(`select r.*,coalesce(nullif(u.name,''),u.email) author_name,u.email author_email,pr.title product_title from requests r left join users u on u.id=r.user_id left join products pr on pr.id=r.product_id where r.client_id=$1 order by r.created_at desc`,[client.id]),
    pool.query('select * from invoices where client_id=$1 order by created_at desc',[client.id]),
    pool.query('select id,email,name,role,created_at from users where client_id=$1 order by created_at',[client.id]),
    pool.query(`select q.* from quotes q join products p on p.id=q.product_id where p.client_id=$1 order by q.created_at desc`,[client.id]),
    pool.query('select * from suppliers where status<>\'archived\' order by name'),
    pool.query(`select pr.*,s.name supplier_name from production_runs pr left join suppliers s on s.id=pr.supplier_id
      join products p on p.id=pr.product_id where p.client_id=$1 order by pr.created_at desc`,[client.id]),
    pool.query(`select qi.* from qc_inspections qi join production_runs pr on pr.id=qi.production_run_id join products p on p.id=pr.product_id
      where p.client_id=$1 order by qi.created_at desc`,[client.id]),
    pool.query(`select sh.* from shipments sh join production_runs pr on pr.id=sh.production_run_id join products p on p.id=pr.product_id
      where p.client_id=$1 order by sh.created_at desc`,[client.id]),
    pool.query(`select a.* from assets a join products p on p.id=a.product_id where p.client_id=$1 order by a.updated_at desc`,[client.id]),
    pool.query(`select av.* from asset_versions av join assets a on a.id=av.asset_id join products p on p.id=a.product_id
      where p.client_id=$1 order by av.created_at desc`,[client.id]),
    pool.query(`select co.*,u.email author_email from comments co left join users u on u.id=co.author_id where co.client_id=$1 order by co.created_at desc`,[client.id]),
    pool.query(`select pc.*,s.name supplier_name from product_configurations pc left join suppliers s on s.id=pc.supplier_id
      join products p on p.id=pc.product_id where p.client_id=$1 order by pc.updated_at desc`,[client.id]),
    pool.query(`select pt.* from price_tiers pt join products p on p.id=pt.product_id where p.client_id=$1 order by pt.product_id,pt.min_quantity`,[client.id])
  ]);products.rows=products.rows.map(withRendering);
  // files sent to the room (All files) and put in a project by staff: they belong in that project's file library too
  const projectRoomFiles=(await pool.query(`select rf.id,rf.project_id,rf.product_id,rf.original_name,rf.size_bytes,rf.mime_type,rf.created_at,rf.uploader_role,rf.client_visible,rf.factory_visible,rf.note,coalesce(nullif(u.name,''),u.email,case when rf.uploader_role='admin' then 'Future Basics' else c.name end) uploader_name
    from room_files rf left join users u on u.id=rf.uploader_id join clients c on c.id=rf.client_id where rf.client_id=$1 and rf.project_id is not null and coalesce(rf.purpose,'')<>'tax-form' order by rf.created_at desc`,[client.id])).rows;
  const shopifyStores=(await liveStores(client.id).catch(()=>[])).map(r=>({...storeView(r),scope:r.scope||''}));
  // the agreements on this room's projects: a digital project's money comes from its contract (value, invoiced, paid), not from product quotes
  const projectContracts=(await pool.query(`select c.id,c.number,c.title,c.status,c.project_id,c.total_cents,c.sent_at,c.executed_at,c.expires_at,
      coalesce((select sum(${askedSql('i')}) from money_invoices i where i.contract_id=c.id and i.status not in ('void','draft')),0)::bigint invoiced_cents,
      coalesce((select sum(p.amount_cents) from money_payments p join money_invoices i on i.id=p.invoice_id where i.contract_id=c.id and i.status<>'void'),0)::bigint paid_cents,
      (select count(*) from money_invoices i where i.contract_id=c.id and i.status not in ('void','draft'))::int invoices
    from contracts c where c.project_id is not null and c.status in ('sent','signed_by_client','executed') and (c.client_id=$1 or c.project_id in (select id from projects where client_id=$1)) order by coalesce(c.executed_at,c.sent_at) desc`,[client.id]).catch(()=>({rows:[]}))).rows
    .map(r=>({id:r.id,number:r.number,title:r.title,status:r.status,projectId:r.project_id,totalCents:Number(r.total_cents),invoicedCents:Number(r.invoiced_cents),paidCents:Number(r.paid_cents),invoices:r.invoices,sentAt:r.sent_at,executedAt:r.executed_at,expiresAt:r.expires_at}));
  // the room's order quotes (several products in one quote: src/order-quote-routes.js), in the shape the console's quote list uses
  const orderQuotes=(await pool.query('select * from order_quotes where client_id=$1 order by created_at desc',[client.id]).catch(()=>({rows:[]}))).rows
    .map(q=>({id:q.id,number:q.number,status:q.status,title:q.title||'',lines:q.lines||[],extras:q.extras||[],totalCents:Number(q.total_cents),marginPct:q.margin_pct==null?null:Number(q.margin_pct),version:q.version,sentAt:q.sent_at,acceptedAt:q.accepted_at,
      reply:q.reply||'',payUrl:q.status==='accepted'?q.pay_url||'':'',payError:q.pay_error||'',dealId:q.deal_id,projectId:q.project_id}));
  return {orderQuotes,projectRoomFiles,shopifyStores,projectContracts,client,projects:projects.rows.map(withSoftware),projectFinancials:projectFinancialRollups(projects.rows,products.rows,quotes.rows,[...invoices.rows,...moneyInvoices,...projectOrders(matchedOrders,invoices.rows)],{internal:true}),projectMessages:projectMessages.rows,projectFiles:projectFiles.rows,clientAssetUploads:clientAssetUploads.rows,products:products.rows,requests:requests.rows,invoices:invoices.rows,users:users.rows,quotes:quotes.rows,
    suppliers:suppliers.rows,productionRuns:productionRuns.rows,qcInspections:qcInspections.rows,shipments:shipments.rows,
    assets:assets.rows,assetVersions:assetVersions.rows,comments:comments.rows,configurations:configurations.rows,priceTiers:priceTiers.rows,payments};
});
app.patch('/v1/admin/clients/:id',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const {name,status,emailDomains,allowedEmails,contactName,contactEmail,contactPhone,websiteUrl,notes,shopifyCustomerId,techPackComped}=req.body||{};
  const domains=emailDomains===undefined?null:await validateClientDomains(emailDomains,req.params.id);
  const comped=techPackComped===undefined||techPackComped===null||techPackComped===''?null:(techPackComped===true||techPackComped==='true');
  const prev=comped===null?null:(await pool.query('select tech_pack_comped from clients where id=$1',[req.params.id])).rows[0];
  const row=(await pool.query(`update clients set name=coalesce($1,name),status=coalesce($2,status),
    email_domains=coalesce($3,email_domains),contact_name=coalesce($4,contact_name),contact_email=coalesce($5,contact_email),
    contact_phone=coalesce($6,contact_phone),website_url=coalesce($7,website_url),notes=coalesce($8,notes),
    shopify_customer_id=coalesce($9,shopify_customer_id),allowed_emails=coalesce($11,allowed_emails),tech_pack_comped=coalesce($12,tech_pack_comped) where id=$10 returning *`,
    [name||null,status||null,domains,contactName||null,contactEmail||null,contactPhone||null,websiteUrl||null,notes||null,shopifyCustomerId||null,req.params.id,allowedEmails===undefined?null:normalizeEmails(allowedEmails),comped])).rows[0];
  if(!row)return reply.code(404).send({error:'Client not found'});
  // Free access granted: any pack of theirs that was waiting for payment starts now, and the change is on the record.
  let unlockedPacks=0;
  if(prev&&comped!==prev.tech_pack_comped){
    await pool.query(`insert into activities(client_id,actor_id,type,summary,metadata) values($1,$2,'tech-pack',$3,$4)`,[row.id,req.auth.sub,comped?`Free tech pack access given to ${row.name}`:`Free tech pack access removed from ${row.name}`,{comped}]).catch(()=>{});
    if(comped)unlockedPacks=await unlockWaitingPacks(row.id);
  }
  return {...row,unlockedPacks};
});
// Turn a website lead into an active client room: grant sign-in access (whole domain for company
// mailboxes, the individual address for personal ones), open their intake projects, and email them the way in.
app.post('/v1/admin/clients/:id/activate',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const client=(await pool.query(`select * from clients where id=$1 and slug<>'future-basics'`,[req.params.id])).rows[0];
  if(!client)return reply.code(404).send({error:'Client not found'});
  const sendWelcome=req.body?.sendWelcome!==false,message=String(req.body?.message||'').trim().slice(0,2000);
  const domain=emailDomain(client.contact_email);
  const domainTaken=Boolean(domain)&&(await pool.query(`select 1 from clients where id<>$1 and $2=any(email_domains)`,[client.id,domain])).rowCount>0;
  const access=planClientAccess(client,{domainTaken});
  if(!access.emailDomains.length&&!access.allowedEmails.length)return reply.code(400).send({error:'Add a contact email to this client before activating the room'});
  const db=await pool.connect();let updated,project;
  try{
    await db.query('begin');
    updated=(await db.query(`update clients set status='active',archived_at=null,archive_previous_status=null,email_domains=$2,allowed_emails=$3,activated_at=coalesce(activated_at,now())
      where id=$1 returning *`,[client.id,access.emailDomains,access.allowedEmails])).rows[0];
    await db.query(`update projects set status='active',updated_at=now() where client_id=$1 and status='intake'`,[client.id]);
    project=(await db.query(`select * from projects where client_id=$1 and archived_at is null order by updated_at desc limit 1`,[client.id])).rows[0]||null;
    await db.query(`insert into activities(client_id,actor_id,type,summary,metadata) values($1,$2,'room-activated',$3,$4)`,
      [client.id,req.auth.sub,'Your private project room is open',{access:access.summary,sendWelcome}]);
    await db.query('commit');
  }catch(error){await db.query('rollback').catch(()=>{});throw error}finally{db.release()}
  let welcomeSent=false,welcomeError=null;
  if(sendWelcome&&updated.contact_email){
    const link=project?`${clientHubUrl}/projects/${project.id}`:clientHubUrl,first=String(updated.contact_name||'').split(' ')[0]||'there';
    try{
      welcomeSent=await sendHubEmail({to:updated.contact_email,subject:`Your Future Basics project room is ready${project?' — '+project.name:''}`,html:hubEmailShell('Your project room is ready',
        `<p>Hi ${emailEscape(first)},</p><p>Your private Future Basics room${project?` for <strong>${emailEscape(project.name)}</strong>`:''} is open. Sign in with <strong>${emailEscape(updated.contact_email)}</strong> — no password, we email you a six-digit code each time.</p>
        ${hubButton(link,'Open your project room')}${message?`<p style="padding:14px 16px;border-left:3px solid #4bff9a;background:#f5f5f2;white-space:pre-wrap">${emailEscape(message)}</p>`:''}
        <p>Inside you will find your brief, every product as it moves from concept through tech pack, sample and production, quotes and tech packs to approve, and a shared thread with us.</p>
        <p style="font-size:12px;color:#717177">${emailEscape(access.summary)}.</p>`),replyTo:req.auth.email||intakeNotificationEmail});
      if(welcomeSent)await pool.query('update clients set welcome_sent_at=now() where id=$1',[client.id]);
    }catch(error){welcomeError=error.message;app.log.error({error,clientId:client.id},'Room activated but welcome email failed')}
  }
  return {client:{...updated,welcome_sent_at:welcomeSent?new Date().toISOString():updated.welcome_sent_at},project,access,welcomeSent,welcomeError,hubUrl:clientHubUrl};
});
app.post('/v1/admin/clients/:id/archive',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const row=(await pool.query(`update clients set archived_at=now(),archive_previous_status=case when status not in ('archive','archived') then status else coalesce(archive_previous_status,'active') end,status='archived'
    where id=$1 and slug<>'future-basics' returning *`,[req.params.id])).rows[0];
  if(!row)return reply.code(404).send({error:'Client not found'});
  return row;
});
// ---- fake prospects (src/intake-screen.js) ----
// The leads in the console, each checked the way the brief form now checks a new one (from the brief it sent), and the submissions the form held.
app.get('/v1/admin/leads/screen',{preHandler:[authenticate,adminOnly]},async()=>{
  const rows=(await pool.query(`select c.id,c.name,c.contact_name,c.contact_email,c.created_at,
      (select r.intake_data from requests r where r.client_id=c.id and r.type='project-intake' and r.intake_data is not null order by r.created_at desc limit 1) intake
    from clients c where c.status='lead' and c.archived_at is null and c.slug<>'future-basics' order by c.created_at desc limit 500`)).rows;
  const leads=rows.map(r=>{const d=r.intake||null,sc=d?screenIntake(d):{score:0,spam:false,reasons:[]};
    return {id:r.id,name:r.name,contactName:r.contact_name||'',contactEmail:r.contact_email||'',createdAt:r.created_at,fromForm:Boolean(d),project:d?.projectName||'',brief:String(d?.projectBrief||'').slice(0,240),score:sc.score,fake:sc.spam,reasons:sc.reasons}});
  const held=(await pool.query(`select id,created_at,data,score,reasons from intake_screened where released_at is null order by created_at desc limit 200`)).rows
    .map(h=>({id:h.id,createdAt:h.created_at,company:h.data.companyName||'',contactName:h.data.contactName||'',email:h.data.email||'',project:h.data.projectName||'',brief:String(h.data.projectBrief||'').slice(0,240),score:h.score,reasons:h.reasons||[]}));
  return {leads,held,fake:leads.filter(l=>l.fake).length};
});
// archive several leads at once (as Archive client does, so Restore brings each back); only leads, never an active client
app.post('/v1/admin/leads/archive',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const ids=[...new Set((Array.isArray(req.body?.ids)?req.body.ids:[]).filter(x=>/^[0-9a-f-]{36}$/i.test(String(x))))].slice(0,500);
  if(!ids.length)return reply.code(400).send({error:'Pick the leads to archive'});
  const rows=(await pool.query(`update clients set archived_at=now(),archive_previous_status=status,status='archived'
    where id=any($1::uuid[]) and status='lead' and archived_at is null and slug<>'future-basics' returning id`,[ids])).rows;
  return {archived:rows.length,ids:rows.map(r=>r.id)};
});
// a held submission that was real after all: saved as the form would have (the lead, its project, the brief), and staff are emailed about it
app.post('/v1/admin/leads/held/:id/release',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  if(!/^[0-9a-f-]{36}$/i.test(req.params.id))return reply.code(404).send({error:'Not found'});
  const h=(await pool.query(`update intake_screened set released_at=now() where id=$1 and released_at is null returning *`,[req.params.id])).rows[0];
  if(!h)return reply.code(404).send({error:'That submission is not held any more'});
  let intake;try{intake=await saveIntake(h.data)}catch(e){await pool.query('update intake_screened set released_at=null where id=$1',[h.id]);throw e}
  await pool.query('update intake_screened set client_id=$2 where id=$1',[h.id,intake.client.id]);
  try{await sendIntakeNotification(intake,[])}catch(error){app.log.warn({error},'a released brief was saved but the staff email failed')}
  return {clientId:intake.client.id};
});
app.post('/v1/admin/clients/:id/restore',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const row=(await pool.query(`update clients set archived_at=null,status=coalesce(archive_previous_status,'active'),archive_previous_status=null
    where id=$1 and slug<>'future-basics' returning *`,[req.params.id])).rows[0];
  if(!row)return reply.code(404).send({error:'Client not found'});
  return row;
});
// Software projects carry a build (the record the showcase shows) and a stage; a product project is as it always was.
const SW_BUILD_STAFF_JSON=`(select json_build_object('id',b.id,'slug',b.slug,'name',b.name,'tagline',b.tagline,'status',b.status,'visibility',b.visibility,'live_url',b.live_url,'stack',b.stack,'highlights',b.highlights,'products',jsonb_array_length(b.catalog),
  'hosting',b.hosting,'repo_url',b.repo_url,'summary',b.summary,'links',b.links,'updated_at',b.updated_at,
  'monitor',(select json_build_object('state',m.state,'http_status',m.http_status,'response_ms',m.response_ms,'checked_at',m.checked_at,'down_since',m.down_since,'cert_expires_at',m.cert_expires_at,'domain_expires_at',m.domain_expires_at,'last_error',m.last_error,
    'up30',(select round(100.0*count(*) filter (where c.ok)/nullif(count(*),0),2)::float from site_checks c where c.build_id=b.id and c.at > now() - interval '30 days')) from site_monitors m where m.build_id=b.id)) from builds b where b.id=pr.build_id)`;
const SW_BUILD_JSON=`(select json_build_object('id',b.id,'slug',b.slug,'name',b.name,'tagline',b.tagline,'status',b.status,'visibility',b.visibility,'live_url',b.live_url,'stack',b.stack,'highlights',b.highlights,'products',jsonb_array_length(b.catalog)) from builds b where b.id=pr.build_id)`;
const withSoftware=p=>p&&p.kind==='software'?{...p,software:softwareView(p,p.build)}:p;
app.post('/v1/admin/clients/:id/projects',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const {status='active',milestone,targetDate}=req.body||{};
  const r=cleanProject(req.body);if(r.error)return reply.code(400).send({error:r.error});const v=r.value;
  if(!(await pool.query(`select 1 from clients where id=$1 and archived_at is null and status not in ('archive','archived')`,[req.params.id])).rowCount)return reply.code(404).send({error:'Active client room not found'});
  let buildId=v.build_id;
  if(buildId&&!(await pool.query('select 1 from builds where id=$1',[buildId])).rowCount)return reply.code(404).send({error:'That build is not there'});
  if(v.kind==='software'&&!buildId&&req.body?.newBuild)buildId=await newBuildFor(pool,v.name);
  const row=(await pool.query(`insert into projects(client_id,name,status,milestone,target_date,kind,build_id,stage) values($5,$1,$2,$3,$4,$6,$7,$8) returning *`,[v.name,status,milestone||null,targetDate||null,req.params.id,v.kind,buildId,v.stage])).rows[0];
  return reply.code(201).send(row);
});
app.patch('/v1/admin/projects/:id',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const {name,status,milestone,targetDate}=req.body||{},b=req.body||{};
  const cur=(await pool.query('select kind,stage,build_id from projects where id=$1',[req.params.id])).rows[0];if(!cur)return reply.code(404).send({error:'Project not found'});
  let stage=cur.stage,buildId=cur.build_id;
  if(b.stage!==undefined){if(cur.kind!=='software')return reply.code(400).send({error:'Only a software project has stages'});if(!STAGE_KEYS.includes(b.stage))return reply.code(400).send({error:'That is not a stage a software project goes through'});stage=b.stage}
  if(b.buildId!==undefined&&!(cur.kind!=='software'&&(b.buildId===null||b.buildId===''))){ // clearing the build of a product project is not an error: it has none
    if(cur.kind!=='software')return reply.code(400).send({error:'Only a software project is tied to a build'});
    if(b.buildId===null||b.buildId==='')buildId=null;
    else{if(!UUID_RE.test(String(b.buildId))||!(await pool.query('select 1 from builds where id=$1',[b.buildId])).rowCount)return reply.code(404).send({error:'That build is not there'});buildId=b.buildId}
  }
  if(cur.kind==='software'&&b.newBuild===true&&!buildId){const nm=name||(await pool.query('select name from projects where id=$1',[req.params.id])).rows[0].name;buildId=await newBuildFor(pool,nm)}
  const row=(await pool.query(`update projects set name=coalesce($1,name),status=coalesce($2,status),milestone=coalesce($3,milestone),
    target_date=coalesce($4,target_date),stage=$6,build_id=$7,updated_at=now() where id=$5 returning *`,[name||null,status||null,milestone||null,targetDate||null,req.params.id,stage,buildId])).rows[0];
  return row;
});
app.get('/v1/admin/projects/:id/share',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const project=(await pool.query(`select pr.id,pr.name,pr.status,pr.archived_at,c.id client_id,c.name client_name
    from projects pr join clients c on c.id=pr.client_id where pr.id=$1`,[req.params.id])).rows[0];
  if(!project)return reply.code(404).send({error:'Project not found'});
  if(project.archived_at||['archive','archived'].includes(project.status))return reply.code(409).send({error:'Restore this project before sharing it'});
  const filename=`${intakeSlug(project.client_name)}-${intakeSlug(project.name)}-collection.pdf`;
  return {projectId:project.id,projectName:project.name,loginUrl:`${clientHubUrl}/projects/${project.id}`,pdfUrl:`/v1/projects/${project.id}/share.pdf`,filename};
});
app.post('/v1/admin/projects/:id/archive',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const row=(await pool.query(`update projects set archived_at=now(),archive_previous_status=case when status not in ('archive','archived') then status else coalesce(archive_previous_status,'active') end,status='archived',updated_at=now()
    where id=$1 returning *`,[req.params.id])).rows[0];
  if(!row)return reply.code(404).send({error:'Project not found'});
  return row;
});
app.post('/v1/admin/projects/:id/restore',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const row=(await pool.query(`update projects set archived_at=null,status=coalesce(archive_previous_status,'active'),archive_previous_status=null,updated_at=now()
    where id=$1 returning *`,[req.params.id])).rows[0];
  if(!row)return reply.code(404).send({error:'Project not found'});
  return row;
});
app.post('/v1/admin/projects/:id/messages',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const body=String(req.body?.body||'').trim(),replyToId=req.body?.replyToId||null;if(!body)return reply.code(400).send({error:'Message required'});
  const project=(await pool.query(`select id,client_id,name from projects where id=$1
    and archived_at is null and status not in ('archive','archived')`,[req.params.id])).rows[0];
  if(!project)return reply.code(404).send({error:'Project not found'});
  if(replyToId&&!(await pool.query('select 1 from project_messages where id=$1 and project_id=$2',[replyToId,project.id])).rowCount)return reply.code(400).send({error:'Reply target is not in this project'});
  const message=(await pool.query(`insert into project_messages(project_id,client_id,author_id,author_role,body,reply_to_id)
    values($1,$2,$3,'admin',$4,$5) returning *`,[project.id,project.client_id,req.auth.sub,body.slice(0,5000),replyToId])).rows[0];
  await pool.query(`update projects set updated_at=now() where id=$1`,[project.id]);
  await pool.query(`insert into notifications(client_id,type,title,entity_type,entity_id) values($1,'project-message',$2,'project',$3)`,[project.client_id,`New message in ${project.name}`,project.id]);
  return reply.code(201).send(message);
});
app.post('/v1/admin/projects/:id/uploads',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const project=(await pool.query(`select id,client_id,name from projects where id=$1
    and archived_at is null and status not in ('archive','archived')`,[req.params.id])).rows[0];if(!project)return reply.code(404).send({error:'Project not found'});
  const part=await req.file();if(!part)return reply.code(400).send({error:'Choose a file to upload'});
  const body=String(req.query?.body||'').trim(),replyToId=req.query?.replyToId||null;
  if(replyToId&&!(await pool.query('select 1 from project_messages where id=$1 and project_id=$2',[replyToId,project.id])).rowCount)return reply.code(400).send({error:'Reply target is not in this project'});
  const message=(await pool.query(`insert into project_messages(project_id,client_id,author_id,author_role,body,reply_to_id)
    values($1,$2,$3,'admin',$4,$5) returning *`,[project.id,project.client_id,req.auth.sub,(body||`Uploaded ${cleanName(part.filename)}`).slice(0,5000),replyToId])).rows[0];
  const file=await storeProjectFile(project,req.auth.sub,'admin',part,message.id);await pool.query('update projects set updated_at=now() where id=$1',[project.id]);
  await pool.query(`insert into notifications(client_id,type,title,entity_type,entity_id) values($1,'project-file',$2,'project',$3)`,[project.client_id,`New file in ${project.name}: ${file.original_name}`,project.id]);
  return reply.code(201).send({message,file});
});
// Staff override of one milestone. Events normally move milestones (src/flow.js); a hand change is checked and logged with its note.
app.patch('/v1/admin/milestones/:id',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const {status,dueDate,responsibleParty,notes,required,clientVisible}=req.body||{};
  if(status&&!MILESTONE_STATUSES.includes(status))return reply.code(400).send({error:`Status must be one of: ${MILESTONE_STATUSES.join(', ')}`});
  if(responsibleParty&&!OWNERS.includes(responsibleParty))return reply.code(400).send({error:`Responsible party must be one of: ${OWNERS.join(', ')}`});
  const before=(await pool.query('select m.*,p.client_id,p.title from milestones m join products p on p.id=m.product_id where m.id=$1',[req.params.id])).rows[0];
  if(!before)return reply.code(404).send({error:'Milestone not found'});
  const row=(await pool.query(`update milestones set status=coalesce($1,status),due_date=coalesce($2,due_date),
    responsible_party=coalesce($3,responsible_party),notes=coalesce($4,notes),required=coalesce($5,required),client_visible=coalesce($6,client_visible),
    completed_at=case when $1='complete' then coalesce(completed_at,now()) when $1 is not null then null else completed_at end where id=$7 returning *`,
    [status||null,dueDate||null,responsibleParty||null,notes||null,typeof required==='boolean'?required:null,typeof clientVisible==='boolean'?clientVisible:null,req.params.id])).rows[0];
  if(row.status==='current')await pool.query(`update products set current_stage=$2,waiting_on=$3,updated_at=now() where id=$1`,[row.product_id,row.name.toLowerCase(),row.responsible_party]);
  const changed=[status&&status!==before.status?`${before.status} → ${status}`:'',responsibleParty&&responsibleParty!==before.responsible_party?`owner ${OWNER_LABELS[responsibleParty]}`:''].filter(Boolean).join(', ');
  if(changed)await pool.query(`insert into activities(client_id,product_id,actor_id,type,summary,metadata) values($1,$2,$3,'flow',$4,$5)`,
    [before.client_id,row.product_id,req.auth.sub,`${row.name} set by hand: ${changed}${notes?` · ${String(notes).slice(0,200)}`:''}`,{milestoneId:row.id,override:true,from:before.status,to:row.status,owner:row.responsible_party}]);
  return row;
});
// One press on a milestone. 'done' checks the current step off and hands the product to the next one (the last step completes the product);
// 'goto' makes any other step the current one, closing everything before it and reopening everything after it (this is also the undo).
// The next owner is the step's own responsible party, so the ball, the queues and the hub follow without anyone filling in a form.
app.post('/v1/admin/milestones/:id/step',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const action=req.body?.action==='goto'?'goto':'done';
  const m=(await pool.query('select m.*,p.client_id,p.title,p.completed_at product_done from milestones m join products p on p.id=m.product_id where m.id=$1',[req.params.id])).rows[0];
  if(!m)return reply.code(404).send({error:'Milestone not found'});
  const rows=(await pool.query('select id,name,status,sort_order,responsible_party from milestones where product_id=$1 order by sort_order',[m.product_id])).rows;
  let target;
  if(action==='goto')target=m;
  else{
    if(['complete','skipped'].includes(m.status))return reply.code(409).send({error:`${m.name} is already ${m.status}`});
    target=rows.find(r=>r.sort_order>m.sort_order&&r.status!=='skipped')||null;
  }
  const owner=target?.responsible_party||null;
  await applyFlow(pool,m.product_id,{stage:target?target.name:null,owner,label:action==='goto'?`${m.name} made the current step`:target?`${m.name} done`:`${m.name} done`,back:true},{actorId:req.auth.sub});
  if(!target)await pool.query('update products set completed_by=$2 where id=$1',[m.product_id,req.auth.sub]);
  if(action==='done'){
    if(!target)await pool.query(`insert into notifications(client_id,type,title,entity_type,entity_id) values($1,'product-complete',$2,'product',$3)`,[m.client_id,`${m.title} is complete`,m.product_id]);
    else if(owner==='client')await pool.query(`insert into notifications(client_id,type,title,entity_type,entity_id) values($1,'handoff',$2,'product',$3)`,[m.client_id,`Your turn: ${target.name} for ${m.title}`,m.product_id]);
  }
  const product=(await pool.query('select id,current_stage,waiting_on,completed_at from products where id=$1',[m.product_id])).rows[0];
  return {product,done:m.name,next:target?{id:target.id,name:target.name,owner}:null};
});

app.post('/v1/admin/suppliers',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const {name,contactEmail,contactPhone,country,leadTimeDays,notes}=req.body||{};if(!name)return reply.code(400).send({error:'Supplier name required'});
  return reply.code(201).send((await pool.query(`insert into suppliers(name,contact_email,contact_phone,country,lead_time_days,notes)
    values($1,$2,$3,$4,$5,$6) on conflict(name) do update set contact_email=excluded.contact_email,contact_phone=excluded.contact_phone,
    country=excluded.country,lead_time_days=excluded.lead_time_days,notes=excluded.notes,updated_at=now() returning *`,
    [name,contactEmail||null,contactPhone||null,country||null,leadTimeDays||null,notes||null])).rows[0]);
});
app.put('/v1/admin/products/:id/configuration',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const product=(await pool.query('select id,client_id,title from products where id=$1',[req.params.id])).rows[0];if(!product)return reply.code(404).send({error:'Product not found'});
  const {supplierId,blankName,material,construction,decorationMethod,decorationLocations=[],artworkWidthIn,artworkHeightIn,colorways=[],sizes=[],variantPlan=[],packaging,fulfillment,moq,sampleRequired=true,leadTimeDays,notes,status='draft'}=req.body||{};
  if(!Array.isArray(decorationLocations)||!Array.isArray(colorways)||!Array.isArray(sizes)||!Array.isArray(variantPlan))return reply.code(400).send({error:'Locations, colorways, sizes, and variant plan must be lists'});
  const config=(await pool.query(`insert into product_configurations(product_id,supplier_id,blank_name,material,construction,decoration_method,decoration_locations,
    artwork_width_in,artwork_height_in,colorways,sizes,variant_plan,packaging,fulfillment,moq,sample_required,lead_time_days,notes,status)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)
    on conflict(product_id) do update set supplier_id=excluded.supplier_id,blank_name=excluded.blank_name,material=excluded.material,
    construction=excluded.construction,decoration_method=excluded.decoration_method,decoration_locations=excluded.decoration_locations,
    artwork_width_in=excluded.artwork_width_in,artwork_height_in=excluded.artwork_height_in,colorways=excluded.colorways,sizes=excluded.sizes,
    variant_plan=excluded.variant_plan,packaging=excluded.packaging,fulfillment=excluded.fulfillment,moq=excluded.moq,
    sample_required=excluded.sample_required,lead_time_days=excluded.lead_time_days,notes=excluded.notes,status=excluded.status,updated_at=now() returning *`,
    [product.id,supplierId||null,blankName||null,material||null,construction||null,decorationMethod||null,decorationLocations,
      artworkWidthIn||null,artworkHeightIn||null,colorways,sizes,JSON.stringify(variantPlan),packaging||null,fulfillment||null,moq||null,
      sampleRequired!==false,leadTimeDays||null,notes||null,status])).rows[0];
  // the sampling fee (cents): quoted once with the product while a sample is required; left as it was when the form does not send it
  const fee=req.body?.sampleFeeCents;if(fee!==undefined){const n=Math.round(Number(fee));if(!Number.isFinite(n)||n<0||n>10000000)return reply.code(400).send({error:'The sampling fee must be an amount of $0 or more'});
    Object.assign(config,(await pool.query('update product_configurations set sample_fee_cents=$2 where product_id=$1 returning sample_fee_cents',[product.id,n])).rows[0]||{})}
  await pool.query('insert into activities(client_id,product_id,actor_id,type,summary) values($1,$2,$3,$4,$5)',[product.client_id,product.id,req.auth.sub,'configuration',`Updated production configuration · ${status}`]);
  return config;
});
app.post('/v1/admin/products/:id/price-tiers',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const {minQuantity,maxQuantity,unitCostCents,wholesaleCents,srpCents,setupCents=0,freightCents=0,dutiesCents=0,leadTimeDays,notes}=req.body||{},dutiesAuto=req.body?.dutiesAuto===true;
  if(!(minQuantity>0)||!(unitCostCents>=0)||!(wholesaleCents>=0)||(maxQuantity&&maxQuantity<minQuantity))return reply.code(400).send({error:'Enter a valid quantity range, unit cost, and wholesale price'});
  if(!(Number.isInteger(Number(dutiesCents||0))&&Number(dutiesCents||0)>=0))return reply.code(400).send({error:'Shipping, duties and tariffs: an amount per unit, or leave it empty'});
  const row=(await pool.query(`insert into price_tiers(product_id,min_quantity,max_quantity,unit_cost_cents,wholesale_cents,srp_cents,setup_cents,freight_cents,lead_time_days,notes,duties_cents,duties_auto)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) on conflict(product_id,min_quantity) do update set max_quantity=excluded.max_quantity,
    unit_cost_cents=excluded.unit_cost_cents,wholesale_cents=excluded.wholesale_cents,srp_cents=excluded.srp_cents,setup_cents=excluded.setup_cents,
    freight_cents=excluded.freight_cents,lead_time_days=excluded.lead_time_days,notes=excluded.notes,duties_cents=excluded.duties_cents,duties_auto=excluded.duties_auto,updated_at=now() returning *`,
    [req.params.id,minQuantity,maxQuantity||null,unitCostCents,wholesaleCents,srpCents||null,setupCents,freightCents,leadTimeDays||null,notes||null,Number(dutiesCents||0),dutiesAuto])).rows[0];
  // a tier whose shipping, duties and tariffs are worked out from its factory cost (src/customs.js) gets the amount now, or once the product is classified
  await productSheet.afterTiers(req.params.id);
  return reply.code(201).send((await pool.query('select * from price_tiers where id=$1',[row.id])).rows[0]);
});
app.post('/v1/admin/products/:id/quotes/from-tier',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const quantity=Number(req.body?.quantity),tier=(await pool.query('select * from price_tiers where id=$1 and product_id=$2',[req.body?.priceTierId,req.params.id])).rows[0];
  if(!tier)return reply.code(404).send({error:'Price tier not found'});if(quantity<tier.min_quantity||(tier.max_quantity&&quantity>tier.max_quantity))return reply.code(400).send({error:'Quantity is outside this price tier'});
  const config=(await pool.query('select * from product_configurations where product_id=$1',[req.params.id])).rows[0];if(!config)return reply.code(400).send({error:'Complete the product configuration first'});
  const version=(await pool.query('select coalesce(max(version),0)+1 v from quotes where product_id=$1',[req.params.id])).rows[0].v;
  const quote=(await pool.query(`insert into quotes(product_id,version,quantity,unit_cost_cents,tooling_cents,freight_cents,wholesale_cents,srp_cents,notes,status,price_tier_id,configuration_snapshot,tech_pack_version,deposit_pct)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9,'issued',$10,$11,(select version from tech_packs where product_id=$1 and published_at is not null),$12) returning *`,[req.params.id,version,quantity,tier.unit_cost_cents,tier.setup_cents,tier.freight_cents,
      tier.wholesale_cents,tier.srp_cents,req.body?.notes||tier.notes||null,tier.id,JSON.stringify(config),depositPct(req.body?.depositPct)])).rows[0];
  await flow(req.params.id,'quote-issued',{actorId:req.auth.sub,note:`v${quote.version}`});
  await syncProductQuoteDeal(pool,quote.id,{actorId:req.auth.sub,log:app.log}); // a deal in Sales at Proposal, worth the quote (a new version updates the product's deal)
  await emailQuoteIssued(req.params.id,quote);
  return reply.code(201).send(quote);
});
app.post('/v1/admin/products/:id/production-runs',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const {supplierId,poNumber,quantity,unitCostCents,status='planned',sampleStatus='not-started',exFactoryDate,etaDate,notes,internalNotes}=req.body||{};
  const product=(await pool.query('select id,client_id,title from products where id=$1',[req.params.id])).rows[0];
  if(!product)return reply.code(404).send({error:'Product not found'});if(!quantity)return reply.code(400).send({error:'Quantity required'});
  const ready=(await pool.query(`select exists(select 1 from approvals where product_id=$1 and kind='sample' and status='approved') sample,(select rush_mode from products where id=$1) rush`,[product.id])).rows[0];
  const early=String(req.body?.earlyReason||'').trim();
  if(!ready.sample&&!ready.rush&&early.length<5)return reply.code(409).send({error:'The client has not approved a sample yet. Request a sample approval first, or give a reason to start production without one.',needsReason:true});
  const run=(await pool.query(`insert into production_runs(product_id,supplier_id,po_number,quantity,unit_cost_cents,status,sample_status,ex_factory_date,eta_date,notes,internal_notes,tech_pack_version)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,(select version from tech_packs where product_id=$1 and locked_at is not null)) returning *`,[product.id,supplierId||null,poNumber||null,quantity,unitCostCents||null,status,sampleStatus,
    exFactoryDate||null,etaDate||null,notes||null,internalNotes||null])).rows[0];
  await pool.query('insert into activities(client_id,product_id,actor_id,type,summary) values($1,$2,$3,$4,$5)',[product.client_id,product.id,req.auth.sub,'production',`Opened production run ${poNumber||run.id}${!ready.sample&&!ready.rush?` without an approved sample: ${early}`:''}`]);
  await flow(product.id,'production-started',{actorId:req.auth.sub});
  return reply.code(201).send(run);
});
app.patch('/v1/admin/production-runs/:id',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const {supplierId,poNumber,quantity,unitCostCents,status,sampleStatus,exFactoryDate,etaDate,notes,internalNotes}=req.body||{};
  const run=(await pool.query(`update production_runs set supplier_id=coalesce($1,supplier_id),po_number=coalesce($2,po_number),quantity=coalesce($3,quantity),
    unit_cost_cents=coalesce($4,unit_cost_cents),status=coalesce($5,status),sample_status=coalesce($6,sample_status),ex_factory_date=coalesce($7,ex_factory_date),
    eta_date=coalesce($8,eta_date),notes=coalesce($9,notes),internal_notes=coalesce($10,internal_notes),updated_at=now() where id=$11 returning *`,
    [supplierId||null,poNumber||null,quantity||null,unitCostCents||null,status||null,sampleStatus||null,exFactoryDate||null,etaDate||null,notes||null,internalNotes||null,req.params.id])).rows[0];
  if(!run)return reply.code(404).send({error:'Production run not found'});return run;
});
app.post('/v1/admin/production-runs/:id/qc',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const {inspector,status='pending',inspectedUnits,defectUnits,checklist={},notes}=req.body||{};
  const run=(await pool.query('select pr.*,p.client_id from production_runs pr join products p on p.id=pr.product_id where pr.id=$1',[req.params.id])).rows[0];
  if(!run)return reply.code(404).send({error:'Production run not found'});
  const qc=(await pool.query(`insert into qc_inspections(production_run_id,inspector,status,inspected_units,defect_units,checklist,notes)
    values($1,$2,$3,$4,$5,$6,$7) returning *`,[run.id,inspector||null,status,inspectedUnits||null,defectUnits||null,JSON.stringify(checklist),notes||null])).rows[0];
  await pool.query('insert into activities(client_id,product_id,actor_id,type,summary) values($1,$2,$3,$4,$5)',[run.client_id,run.product_id,req.auth.sub,'quality',`QC ${status}: ${defectUnits||0} defects`]);
  await flow(run.product_id,['passed','pass','approved'].includes(String(status).toLowerCase())?'qc-passed':'qc-started',{actorId:req.auth.sub});
  return reply.code(201).send(qc);
});
app.post('/v1/admin/production-runs/:id/shipments',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const {carrier,trackingNumber,trackingUrl,status='preparing',destination,shippedAt,etaDate}=req.body||{};
  const run=(await pool.query('select id,product_id from production_runs where id=$1',[req.params.id])).rows[0];if(!run)return reply.code(404).send({error:'Production run not found'});
  const shipment=(await pool.query(`insert into shipments(production_run_id,carrier,tracking_number,tracking_url,status,destination,shipped_at,eta_date)
    values($1,$2,$3,$4,$5,$6,$7,$8) returning *`,[run.id,carrier||null,trackingNumber||null,trackingUrl||null,status,destination||null,shippedAt||null,etaDate||null])).rows[0];
  await shipmentFlow(shipment,run.product_id,req.auth.sub);
  return reply.code(201).send(shipment);
});
app.patch('/v1/admin/shipments/:id',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const {carrier,trackingNumber,trackingUrl,status,destination,shippedAt,etaDate,deliveredAt}=req.body||{};
  const shipment=(await pool.query(`update shipments set carrier=coalesce($1,carrier),tracking_number=coalesce($2,tracking_number),tracking_url=coalesce($3,tracking_url),
    status=coalesce($4,status),destination=coalesce($5,destination),shipped_at=coalesce($6,shipped_at),eta_date=coalesce($7,eta_date),
    delivered_at=coalesce($8,delivered_at),updated_at=now() where id=$9 returning *`,[carrier||null,trackingNumber||null,trackingUrl||null,status||null,destination||null,
    shippedAt||null,etaDate||null,deliveredAt||null,req.params.id])).rows[0];if(!shipment)return reply.code(404).send({error:'Shipment not found'});
  const run=(await pool.query('select product_id from production_runs where id=$1',[shipment.production_run_id])).rows[0];
  if(run)await shipmentFlow(shipment,run.product_id,req.auth.sub);
  return shipment;
});
// A shipment on its way waits on the client to receive it; a delivered one completes the product.
async function shipmentFlow(shipment,productId,actorId){
  const st=String(shipment.status||'').toLowerCase();
  if(shipment.delivered_at||st==='delivered')return flow(productId,'delivered',{actorId});
  if(shipment.shipped_at||['shipped','in-transit','in transit'].includes(st))return flow(productId,'shipped',{actorId});
}
app.post('/v1/admin/products/:id/assets',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const product=(await pool.query('select * from products where id=$1',[req.params.id])).rows[0];if(!product)return reply.code(404).send({error:'Product not found'});
  const name=String(req.query?.name||'').trim(),kind=String(req.query?.kind||'artwork'),visibility=req.query?.visibility==='internal'?'internal':'client';
  if(!name)return reply.code(400).send({error:'Asset name required'});const part=await req.file();if(!part)return reply.code(400).send({error:'One file is required'});
  const asset=(await pool.query(`insert into assets(product_id,name,kind,visibility) values($1,$2,$3,$4)
    on conflict(product_id,name) do update set kind=excluded.kind,visibility=excluded.visibility,updated_at=now() returning *`,[product.id,name,kind,visibility])).rows[0];
  const version=await storeAssetVersion(asset,req.auth.sub,part,req.query?.notes,'admin');
  await pool.query('insert into activities(client_id,product_id,actor_id,type,summary) values($1,$2,$3,$4,$5)',[product.client_id,product.id,req.auth.sub,'asset',`Uploaded ${asset.name} v${version.version}`]);
  if(asset.visibility==='client')await pool.query(`insert into notifications(client_id,type,title,entity_type,entity_id) values($1,'file',$2,'product',$3)`,[product.client_id,`New in your folder: ${asset.name} v${version.version}`,product.id]).catch(()=>{});
  return reply.code(201).send({asset:{...asset,current_version:version.version},version});
});
app.post('/v1/admin/assets/:id/versions',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const asset=(await pool.query('select a.*,p.client_id from assets a join products p on p.id=a.product_id where a.id=$1',[req.params.id])).rows[0];
  if(!asset)return reply.code(404).send({error:'Asset not found'});const part=await req.file();if(!part)return reply.code(400).send({error:'One file is required'});
  const version=await storeAssetVersion(asset,req.auth.sub,part,req.query?.notes,'admin');await pool.query('insert into activities(client_id,product_id,actor_id,type,summary) values($1,$2,$3,$4,$5)',[asset.client_id,asset.product_id,req.auth.sub,'asset',`Uploaded ${asset.name} v${version.version}`]);
  if(asset.visibility==='client'&&asset.kind!=='tech-pack')await pool.query(`insert into notifications(client_id,type,title,entity_type,entity_id) values($1,'file',$2,'product',$3)`,[asset.client_id,`New in your folder: ${asset.name} v${version.version}`,asset.product_id]).catch(()=>{});
  return reply.code(201).send(version);
});
app.patch('/v1/admin/assets/:id',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const {name,kind,status,visibility}=req.body||{};const asset=(await pool.query(`update assets set name=coalesce($1,name),kind=coalesce($2,kind),status=coalesce($3,status),
    visibility=coalesce($4,visibility),updated_at=now() where id=$5 returning *`,[name||null,kind||null,status||null,visibility||null,req.params.id])).rows[0];
  if(!asset)return reply.code(404).send({error:'Asset not found'});return asset;
});
app.post('/v1/products/:id/assets',{preHandler:authenticate},async(req,reply)=>{
  const product=(await pool.query('select * from products where id=$1 and client_id=$2',[req.params.id,req.auth.clientId])).rows[0];if(!product)return reply.code(404).send({error:'Product not found'});
  const name=String(req.query?.name||'Client upload').trim(),kind=String(req.query?.kind||'artwork');const part=await req.file();if(!part)return reply.code(400).send({error:'One file is required'});
  const asset=(await pool.query(`insert into assets(product_id,name,kind,visibility) values($1,$2,$3,'client')
    on conflict(product_id,name) do update set kind=excluded.kind,visibility='client',updated_at=now() returning *`,[product.id,name,kind])).rows[0];
  const version=await storeAssetVersion(asset,req.auth.sub,part,req.query?.notes,'client');await pool.query('insert into notifications(client_id,type,title,entity_type,entity_id) values($1,$2,$3,$4,$5)',
    [product.client_id,'client-upload',`Client uploaded ${asset.name} v${version.version}`,'asset',asset.id]);
  return reply.code(201).send({asset:{...asset,current_version:version.version},version});
});
app.get('/v1/asset-versions/:id/download',{preHandler:authenticate},async(req,reply)=>{
  const row=(await pool.query(`select av.*,a.visibility,p.client_id from asset_versions av join assets a on a.id=av.asset_id join products p on p.id=a.product_id where av.id=$1`,[req.params.id])).rows[0];
  if(!row||((req.auth.role!=='admin')&&(row.client_id!==req.auth.clientId||row.visibility!=='client')))return reply.code(404).send({error:'File not found'});
  return reply.type(row.mime_type||'application/octet-stream').header('content-disposition',`attachment; filename*=UTF-8''${encodeURIComponent(row.original_name)}`).send(createReadStream(join(uploadDir,row.storage_name)));
});

// ---- The product's folder: every file the client is owed for one product, as a list and as one zip ----
async function folderProduct(req,reply){
  const p=(await pool.query('select p.id,p.client_id,p.title from products p where p.id=$1',[req.params.id])).rows[0];
  if(!p||(req.auth.role!=='admin'&&p.client_id!==req.auth.clientId)){reply.code(404).send({error:'Product not found'});return null}
  return p;
}
const folderDirs=()=>({pool,uploadDir,meshDir:meshDir()});
app.get('/v1/products/:id/files',{preHandler:authenticate},async(req,reply)=>{
  const product=await folderProduct(req,reply);if(!product)return;
  const admin=req.auth.role==='admin',tp=(await pool.query('select version,published_at from tech_packs where product_id=$1',[product.id])).rows[0];
  // a published pack with no PDF yet (published before the folder existed, or a moment ago) is being made: the list says so and fills in
  const missing=tp?.published_at?Number((await pool.query(`select count(*)::int n from tech_pack_versions v join tech_packs t on t.id=v.tech_pack_id where t.product_id=$1 and not exists(select 1 from asset_versions av join assets a on a.id=av.asset_id where a.product_id=$1 and a.kind='tech-pack' and av.notes='pack v'||v.version)`,[product.id])).rows[0].n):0;
  if(missing>0)ensureAllPdfs({pool,uploadDir,productId:product.id}).catch(err=>app.log.warn({err:err.message},'folder PDFs not made'));
  const list=await listFiles({...folderDirs(),product,admin});
  return {product:{id:product.id,title:product.title},...list,pending:missing>0,zipUrl:`/v1/products/${product.id}/files.zip`,
    groups:list.groups.map(g=>({...g,items:g.items.map(i=>({...i,url:`/v1/products/${product.id}/files/${encodeURIComponent(i.id)}`}))}))};
});
app.get('/v1/products/:id/files.zip',{preHandler:authenticate},async(req,reply)=>{
  const product=await folderProduct(req,reply);if(!product)return;
  try{
    await ensureAllPdfs({pool,uploadDir,productId:product.id}).catch(err=>app.log.warn({err:err.message},'folder PDFs not made'));
    const z=await buildZip({...folderDirs(),product,admin:req.auth.role==='admin'});
    return reply.type('application/zip').header('content-disposition',`attachment; filename="${z.name}"`).send(z.buf);
  }catch(e){return reply.code(e.statusCode||500).send({error:e.message})}
});
app.get('/v1/products/:id/files/:fid',{preHandler:authenticate},async(req,reply)=>{
  const product=await folderProduct(req,reply);if(!product)return;
  const f=await readItem({...folderDirs(),product,id:decodeURIComponent(req.params.fid),admin:req.auth.role==='admin'});
  if(!f)return reply.code(404).send({error:'File not found'});
  return reply.type(f.mime).header('content-disposition',`attachment; filename*=UTF-8''${encodeURIComponent(f.name)}`).send(f.buf);
});
// Staff erase an uploaded file from a product's folder (one version of it: an asset left with no versions goes too). Only uploaded files
// (av:...) can be erased here: the tech pack PDF is made again from the published pack, and pictures inside the pack, the hero, colourways
// and the 3D model are removed where they are made. An approval that pointed at the version keeps its record without the file.
app.delete('/v1/admin/products/:id/files/:fid',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const m=/^av:([0-9a-f-]{36})$/i.exec(decodeURIComponent(String(req.params.fid||'')));if(!m)return reply.code(400).send({error:'Only uploaded files can be erased here'});
  const v=(await pool.query(`select av.*,a.name asset_name,a.kind,a.product_id,p.client_id from asset_versions av join assets a on a.id=av.asset_id join products p on p.id=a.product_id where av.id=$1 and a.product_id=$2`,[m[1],req.params.id])).rows[0];
  if(!v)return reply.code(404).send({error:'File not found'});
  if(v.kind==='tech-pack')return reply.code(409).send({error:'The tech pack PDF is made from the published pack and would come back. Change or unpublish the pack instead.'});
  const db=await pool.connect();let left=0;
  try{
    await db.query('begin');
    await db.query('update approvals set asset_version_id=null where asset_version_id=$1',[v.id]);
    await db.query('update assets set approved_version_id=null where approved_version_id=$1',[v.id]);
    await db.query('delete from asset_versions where id=$1',[v.id]);
    left=Number((await db.query('select coalesce(max(version),0)::int n from asset_versions where asset_id=$1',[v.asset_id])).rows[0].n);
    if(left)await db.query('update assets set current_version=$2,updated_at=now() where id=$1',[v.asset_id,left]);else await db.query('delete from assets where id=$1',[v.asset_id]);
    await db.query('insert into activities(client_id,product_id,actor_id,type,summary) values($1,$2,$3,$4,$5)',[v.client_id,v.product_id,UUID_RE.test(String(req.auth.sub||''))?req.auth.sub:null,'asset',`Erased ${v.asset_name} v${v.version} (${v.original_name})`]);
    await db.query('commit');
  }catch(e){await db.query('rollback').catch(()=>{});throw e}finally{db.release()}
  await unlink(join(uploadDir,v.storage_name)).catch(()=>{});
  return {deleted:true,versionsLeft:left};
});
// Pictures already saved for this client, to pick from instead of uploading again: this product's folder, then the project's files, then the rest of the room.
// A client sees what a client may see; staff see everything in the room. Each item has the URL the page fetches it from.
const PICK_MIME=/^image\/(png|jpe?g|webp|svg\+xml)$/i;
app.get('/v1/products/:id/pick-images',{preHandler:authenticate},async(req,reply)=>{
  const product=await folderProduct(req,reply);if(!product)return;
  const admin=req.auth.role==='admin',full=(await pool.query('select project_id from products where id=$1',[product.id])).rows[0];
  const items=[],seen=new Set();
  const add=i=>{const k=`${i.name}|${i.bytes}`;if(!PICK_MIME.test(i.mime)||seen.has(k)&&i.bytes)return;seen.add(k);items.push(i)};
  const list=await listFiles({...folderDirs(),product,admin});
  for(const g of list.groups)for(const i of g.items){if(i.source==='model'||!i.latest)continue;add({id:i.id,name:i.name,label:i.label||i.name,mime:i.mime,bytes:i.bytes||0,at:i.at,where:'This product',url:`/v1/products/${product.id}/files/${encodeURIComponent(i.id)}`})}
  for(const f of (await listRoomFiles(pool,product.client_id,{admin})).map(roomFileView)){
    const mine=f.productId===product.id,project=full?.project_id&&f.projectId===full.project_id;
    add({id:f.id,name:f.name,label:f.name,mime:f.mime,bytes:f.bytes,at:f.at,where:mine?'This product':project?'This project':'Your room',url:f.url});
  }
  const rank={'This product':0,'This project':1,'Your room':2};
  return {items:items.sort((a,b)=>rank[a.where]-rank[b.where]||new Date(b.at)-new Date(a.at)).slice(0,120)};
});
// The same list before a product exists (starting a tech pack from the hub): what was sent to the room, and the pictures kept in the client's product folders.
app.get('/v1/pick-images',{preHandler:authenticate},async(req,reply)=>{
  if(req.auth.role==='admin')return reply.code(403).send({error:'Open a tech pack to choose from its files'});
  const items=[],seen=new Set();
  const add=i=>{const k=`${i.name}|${i.bytes}`;if(!PICK_MIME.test(i.mime)||seen.has(k)&&i.bytes)return;seen.add(k);items.push(i)};
  for(const f of (await listRoomFiles(pool,req.auth.clientId)).map(roomFileView))add({id:f.id,name:f.name,label:f.name,mime:f.mime,bytes:f.bytes,at:f.at,where:'Your room',url:f.url});
  const rows=(await pool.query(`select av.id,av.original_name,av.mime_type,av.size_bytes,av.created_at,p.id product_id,p.title from asset_versions av join assets a on a.id=av.asset_id and av.version=a.current_version join products p on p.id=a.product_id
    where p.client_id=$1 and a.visibility='client' and av.mime_type like 'image/%' order by av.created_at desc limit 80`,[req.auth.clientId])).rows;
  for(const r of rows)add({id:`av:${r.id}`,name:r.original_name,label:r.original_name,mime:r.mime_type,bytes:Number(r.size_bytes)||0,at:r.created_at,where:r.title,url:`/v1/products/${r.product_id}/files/${encodeURIComponent('av:'+r.id)}`});
  return {items:items.slice(0,120)};
});
app.post('/v1/admin/comments',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const {productId,assetId,approvalId,body,visibility='client'}=req.body||{};if(!body?.trim())return reply.code(400).send({error:'Comment required'});
  const product=(await pool.query('select * from products where id=$1',[productId])).rows[0];if(!product)return reply.code(404).send({error:'Product not found'});
  const comment=(await pool.query(`insert into comments(client_id,product_id,asset_id,approval_id,author_id,author_role,body,visibility)
    values($1,$2,$3,$4,$5,'admin',$6,$7) returning *`,[product.client_id,product.id,assetId||null,approvalId||null,req.auth.sub,String(body).slice(0,5000),visibility==='internal'?'internal':'client'])).rows[0];
  if(comment.visibility==='client')await pool.query('insert into notifications(client_id,type,title,entity_type,entity_id) values($1,$2,$3,$4,$5)',[product.client_id,'staff-comment',`Future Basics commented on ${product.title}`,'comment',comment.id]);
  return reply.code(201).send(comment);
});
app.post('/v1/comments',{preHandler:authenticate},async(req,reply)=>{
  const {productId,assetId,approvalId,body}=req.body||{};if(!body?.trim())return reply.code(400).send({error:'Comment required'});
  const product=(await pool.query('select * from products where id=$1 and client_id=$2',[productId,req.auth.clientId])).rows[0];if(!product)return reply.code(404).send({error:'Product not found'});
  const comment=(await pool.query(`insert into comments(client_id,product_id,asset_id,approval_id,author_id,author_role,body,visibility)
    values($1,$2,$3,$4,$5,'client',$6,'client') returning *`,[product.client_id,product.id,assetId||null,approvalId||null,req.auth.sub,String(body).slice(0,5000)])).rows[0];
  const mentions=(String(body).match(/@[a-zA-Z0-9._-]+/g)||[]).join(', ');await pool.query('insert into notifications(client_id,type,title,entity_type,entity_id) values($1,$2,$3,$4,$5)',
    [product.client_id,'client-comment',`Client commented on ${product.title}${mentions?' · '+mentions:''}`,'comment',comment.id]);
  await pool.query('insert into activities(client_id,product_id,actor_id,type,summary) values($1,$2,$3,$4,$5)',[product.client_id,product.id,req.auth.sub,'comment','Client added a comment']);
  return reply.code(201).send(comment);
});
// A product's comments as a chat thread. The client sees what was shared with them; staff also see internal notes, marked as such.
async function productThread(productId,{admin=false,clientId=null}={}){
  if(!UUID_RE.test(String(productId)))return null;
  const product=(await pool.query(`select id,title from products where id=$1${admin?'':' and client_id=$2'}`,admin?[productId]:[productId,clientId])).rows[0];
  if(!product)return null;
  const rows=(await pool.query(`select cm.id,cm.author_role,cm.body,cm.created_at,cm.visibility,
      case when cm.author_role='admin' then coalesce(nullif(u.name,''),'Future Basics') else coalesce(nullif(u.name,''),nullif(c.contact_name,''),c.name) end author_name
    from comments cm left join users u on u.id=cm.author_id join clients c on c.id=cm.client_id where cm.product_id=$1${admin?'':` and cm.visibility='client'`} order by cm.created_at desc limit 300`,[product.id])).rows.reverse();
  return {product,messages:rows.map(c=>({id:c.id,author_role:c.author_role,author_name:c.author_name,body:c.body,created_at:c.created_at,reply_to_id:null,files:[],
    ...(c.visibility==='internal'?{internal:true,tag:'Internal note · only Future Basics sees this'}:{})})),events:[]};
}
app.get('/v1/products/:id/thread',{preHandler:authenticate},async(req,reply)=>(await productThread(req.params.id,{clientId:req.auth.clientId}))||reply.code(404).send({error:'Product not found'}));
app.get('/v1/admin/products/:id/thread',{preHandler:[authenticate,adminOnly]},async(req,reply)=>(await productThread(req.params.id,{admin:true}))||reply.code(404).send({error:'Product not found'}));
// ---- Message center: one conversation per project (plus a "general" one per client for signals that belong to no project) ----
// Messages are the bubbles. Notifications are what happened around them (a tech pack was submitted, a quote was decided) and show
// as small centred lines. The notifications our own messages create are not shown or counted: the bubble already says it.
const NOTE_SCOPED_SQL=`select n.id,n.client_id,n.type,n.title,n.entity_type,n.entity_id,n.read_at,n.created_at,
  case n.entity_type when 'project' then n.entity_id
    when 'product' then (select p.project_id::text from products p where p.id::text=n.entity_id)
    when 'quote' then (select p.project_id::text from quotes q join products p on p.id=q.product_id where q.id::text=n.entity_id)
    when 'room-file' then (select rf.project_id::text from room_files rf where rf.id::text=n.entity_id) end project_id
  from notifications n`;
const OWN_NOTE_TYPES=['project-message','project-file'],BUBBLE_NOTE_TYPES=['project-message','project-file','client-project-message','client-project-file'];
const UUID_RE=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function convKey(key){const k=String(key||'');if(UUID_RE.test(k))return {project:k};const m=/^general-([0-9a-f-]{36})$/i.exec(k);return m&&UUID_RE.test(m[1])?{general:m[1]}:null}
app.get('/v1/admin/message-center',{preHandler:[authenticate,adminOnly]},async()=>{
  const live=`c.archived_at is null and c.status not in ('archive','archived') and c.slug<>'future-basics'`;
  const projects=(await pool.query(`select pr.id project_id,pr.name project_name,c.id client_id,c.name client_name,
      (select pm.body from project_messages pm where pm.project_id=pr.id order by pm.created_at desc limit 1) last_body,
      (select pm.author_role from project_messages pm where pm.project_id=pr.id order by pm.created_at desc limit 1) last_role,
      (select max(pm.created_at) from project_messages pm where pm.project_id=pr.id) last_message_at
    from projects pr join clients c on c.id=pr.client_id where pr.archived_at is null and pr.status not in ('archive','archived') and ${live}`)).rows;
  const unread=(await pool.query(`select s.*,c.name client_name from (${NOTE_SCOPED_SQL}) s join clients c on c.id=s.client_id
    where s.read_at is null and not (s.type=any($1)) and ${live} order by s.created_at desc limit 500`,[OWN_NOTE_TYPES])).rows;
  const byProject=new Map(),general=new Map();
  for(const n of unread){
    if(n.project_id&&projects.some(p=>p.project_id===n.project_id)){const g=byProject.get(n.project_id)||{count:0,latest:n};g.count++;byProject.set(n.project_id,g)}
    else{const g=general.get(n.client_id)||{count:0,latest:n,client_name:n.client_name};g.count++;general.set(n.client_id,g)}
  }
  const out=[];
  for(const p of projects){
    const u=byProject.get(p.project_id);if(!p.last_message_at&&!u)continue;
    const noteAt=u?.latest.created_at,msgAt=p.last_message_at,lastAt=(noteAt&&(!msgAt||new Date(noteAt)>new Date(msgAt)))?noteAt:msgAt;
    out.push({key:p.project_id,kind:'project',clientId:p.client_id,clientName:p.client_name,projectId:p.project_id,projectName:p.project_name,unread:u?.count||0,lastAt,
      preview:p.last_body?`${p.last_role==='admin'?'You: ':''}${p.last_body}`.slice(0,140):u.latest.title,lastRole:p.last_body?p.last_role:'event'});
  }
  for(const [clientId,g] of general)out.push({key:`general-${clientId}`,kind:'general',clientId,clientName:g.client_name,projectId:null,projectName:'General',unread:g.count,lastAt:g.latest.created_at,preview:g.latest.title,lastRole:'event'});
  out.sort((a,b)=>new Date(b.lastAt)-new Date(a.lastAt));
  return {conversations:out.slice(0,80),unread:out.reduce((n,c)=>n+c.unread,0)};
});
app.get('/v1/admin/message-center/:key',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const k=convKey(req.params.key);if(!k)return reply.code(404).send({error:'Conversation not found'});
  let meta,messages=[],files=[],events;
  if(k.project){
    meta=(await pool.query(`select pr.id project_id,pr.name project_name,c.id client_id,c.name client_name from projects pr join clients c on c.id=pr.client_id where pr.id=$1`,[k.project])).rows[0];
    if(!meta)return reply.code(404).send({error:'Conversation not found'});
    messages=(await pool.query(`select pm.id,pm.author_role,pm.body,pm.reply_to_id,pm.created_at,coalesce(nullif(u.name,''),case when pm.author_role='client' then nullif(c.contact_name,'') end,u.email,case when pm.author_role='admin' then 'Future Basics' else c.name end) author_name
      from project_messages pm left join users u on u.id=pm.author_id join clients c on c.id=pm.client_id where pm.project_id=$1 order by pm.created_at desc limit 200`,[k.project])).rows.reverse();
    files=(await pool.query(`select id,message_id,original_name,size_bytes from project_files where project_id=$1 and message_id is not null`,[k.project])).rows;
    events=(await pool.query(`select s.id,s.type,s.title,s.entity_type,s.entity_id,s.read_at,s.created_at from (${NOTE_SCOPED_SQL}) s where s.project_id=$1 and not (s.type=any($2)) order by s.created_at desc limit 60`,[k.project,BUBBLE_NOTE_TYPES])).rows.reverse();
  }else{
    meta=(await pool.query(`select c.id client_id,c.name client_name from clients c where c.id=$1`,[k.general])).rows[0];
    if(!meta)return reply.code(404).send({error:'Conversation not found'});
    meta={...meta,project_id:null,project_name:'General'};
    events=(await pool.query(`select s.id,s.type,s.title,s.entity_type,s.entity_id,s.read_at,s.created_at from (${NOTE_SCOPED_SQL}) s where s.client_id=$1 and (s.project_id is null or not exists(select 1 from projects pr where pr.id::text=s.project_id and pr.archived_at is null)) and not (s.type=any($2)) order by s.created_at desc limit 60`,[k.general,BUBBLE_NOTE_TYPES])).rows.reverse();
  }
  const links=await eventLinks(events,meta.client_id);
  return {conversation:{key:req.params.key,kind:k.project?'project':'general',clientId:meta.client_id,clientName:meta.client_name,projectId:meta.project_id,projectName:meta.project_name},
    messages:messages.map(m=>({...m,files:files.filter(f=>f.message_id===m.id)})),
    events:events.map(e=>{const link=links.get(e.id)||null;return {id:e.id,type:e.type,title:e.title,createdAt:e.created_at,unread:!e.read_at,productId:link?.kind==='product'?link.id:null,link}})};
});
// Where an update line leads: the file a client sent (while it is still in the room), the product a comment, quote or file is on, or the
// project. Nothing when the thing is gone, so a line never links to a missing page.
async function eventLinks(events,clientId){
  const out=new Map(),ids=t=>[...new Set(events.filter(e=>e.entity_type===t&&UUID_RE.test(String(e.entity_id))).map(e=>String(e.entity_id)))];
  const q=async(t,sql)=>{const a=ids(t);return a.length?(await pool.query(sql,[a,clientId])).rows:[]};
  const [files,products,comments,quotes,projects]=await Promise.all([
    q('room-file','select id::text,original_name from room_files where id::text=any($1) and client_id=$2'),
    q('product','select id::text from products where id::text=any($1) and client_id=$2'),
    q('comment','select id::text,product_id::text from comments where id::text=any($1) and client_id=$2 and product_id is not null'),
    q('quote','select q.id::text,q.product_id::text from quotes q join products p on p.id=q.product_id where q.id::text=any($1) and p.client_id=$2'),
    q('project','select id::text from projects where id::text=any($1) and client_id=$2')]);
  const by=(rows,f)=>new Map(rows.map(r=>[r.id,f(r)]));
  const maps={'room-file':by(files,r=>({kind:'file',id:`rf:${r.id}`,name:r.original_name,url:`/v1/room-files/${encodeURIComponent('rf:'+r.id)}/download`})),
    product:by(products,r=>({kind:'product',id:r.id})),comment:by(comments,r=>({kind:'product',id:r.product_id})),quote:by(quotes,r=>({kind:'product',id:r.product_id})),
    project:by(projects,r=>({kind:'project',id:r.id}))};
  for(const e of events){const l=maps[e.entity_type]?.get(String(e.entity_id));if(l)out.set(e.id,l)}
  return out;
}
app.post('/v1/admin/message-center/:key/read',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const k=convKey(req.params.key);if(!k)return reply.code(404).send({error:'Conversation not found'});
  const r=k.project
    ?await pool.query(`update notifications set read_at=now() where read_at is null and id in (select s.id from (${NOTE_SCOPED_SQL}) s where s.project_id=$1)`,[k.project])
    :await pool.query(`update notifications set read_at=now() where read_at is null and id in (select s.id from (${NOTE_SCOPED_SQL}) s where s.client_id=$1 and (s.project_id is null or not exists(select 1 from projects pr where pr.id::text=s.project_id and pr.archived_at is null)))`,[k.general]);
  return {read:r.rowCount};
});
app.patch('/v1/admin/notifications/:id/read',{preHandler:[authenticate,adminOnly]},async req=>
  (await pool.query('update notifications set read_at=now() where id=$1 returning *',[req.params.id])).rows[0]
);
app.post('/v1/admin/products/:id/quotes',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const {quantity,unitCostCents,toolingCents=0,freightCents=0,wholesaleCents,srpCents,expiresAt,notes}=req.body||{};
  const version=(await pool.query('select coalesce(max(version),0)+1 v from quotes where product_id=$1',[req.params.id])).rows[0].v;
  const quote=(await pool.query(`insert into quotes(product_id,version,quantity,unit_cost_cents,tooling_cents,freight_cents,wholesale_cents,srp_cents,expires_at,notes,status,tech_pack_version,deposit_pct)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'issued',(select version from tech_packs where product_id=$1 and published_at is not null),$11) returning *`,[req.params.id,version,quantity,unitCostCents,toolingCents,freightCents,wholesaleCents||null,srpCents||null,expiresAt||null,notes||null,depositPct(req.body?.depositPct)])).rows[0];
  await flow(req.params.id,'quote-issued',{actorId:req.auth.sub,note:`v${quote.version}`});
  await syncProductQuoteDeal(pool,quote.id,{actorId:req.auth.sub,log:app.log}); // a deal in Sales at Proposal, worth the quote (a new version updates the product's deal)
  await emailQuoteIssued(req.params.id,quote);
  return reply.code(201).send(quote);
});
// The client hears about a new quote; they decide it in the hub ("Waiting on you").
async function emailQuoteIssued(productId,quote){
  const p=(await pool.query('select title,client_id from products where id=$1',[productId])).rows[0];if(!p)return false;
  const total=quoteTotalCents(quote),pct=quote.deposit_pct??DEFAULT_DEPOSIT_PCT;
  return notifyClientContact(p.client_id,{subject:`Quote v${quote.version} for ${p.title}`,title:'A quote is ready for you',
    body:`<p>Quote v${quote.version} for <strong>${emailEscape(p.title)}</strong> is in your hub: ${emailEscape(quote.quantity)} units, <strong>${(total/100).toFixed(2)} ${emailEscape(quote.currency||'USD')}</strong> in total${pct?`, with a ${pct}% sample deposit when you accept`:''}.</p><p>Accept it or decline it from <strong>Waiting on you</strong> at the top of your hub.</p>${hubButton(`${clientHubUrl}/`,'Review the quote')}`});
}
// ---- Sample deposit. Accepting a quote invoices a share of it (SAMPLE_DEPOSIT_PCT, 50 by default, or the quote's own figure) as a
// Shopify draft order sent to the client. Its payment starts the sample: Future Basics signs and the factory gets the pack. A quote
// with a 0% deposit moves on at once. Without Shopify the invoice is recorded as due and staff send the payment link themselves.
const DEFAULT_DEPOSIT_PCT=Math.min(100,Math.max(0,Number(process.env.SAMPLE_DEPOSIT_PCT??50)));
const depositPct=v=>{if(v===undefined||v===null||v==='')return DEFAULT_DEPOSIT_PCT;const n=Math.round(Number(v));return Number.isFinite(n)?Math.min(100,Math.max(0,n)):DEFAULT_DEPOSIT_PCT};
const quoteTotalCents=q=>Number(q.quantity||0)*Number(q.wholesale_cents||q.unit_cost_cents||0)+Number(q.tooling_cents||0)+Number(q.freight_cents||0);
async function createDepositInvoice(quoteId,actorId=null){
  const q=(await pool.query(`select q.*,p.title product_title,p.client_id,p.project_id,c.name client_name,c.shopify_customer_id,c.contact_email
    from quotes q join products p on p.id=q.product_id join clients c on c.id=p.client_id where q.id=$1`,[quoteId])).rows[0];
  if(!q||q.status!=='accepted')return null;
  const existing=(await pool.query(`select * from invoices where quote_id=$1 and kind='deposit'`,[q.id])).rows[0];if(existing)return existing;
  const pct=q.deposit_pct??DEFAULT_DEPOSIT_PCT,amount=Math.round(quoteTotalCents(q)*pct/100);
  if(!pct||amount<=0){await flow(q.product_id,'deposit-paid',{actorId,note:`no sample deposit on quote v${q.version}`});return null}
  let number=`DEP-${q.product_id.slice(0,6).toUpperCase()}-Q${q.version}`,url=null,draftId=null,sent=false;
  if(shopifyConfigured()){
    try{
      const money=c=>({amount:(Number(c)/100).toFixed(2),currencyCode:q.currency});
      const input={lineItems:[{title:`Sample deposit (${pct}%) — ${q.product_title}, quote v${q.version}`,quantity:1,requiresShipping:false,taxable:false,originalUnitPriceWithCurrency:money(amount)}],
        email:q.contact_email||undefined,customerId:q.shopify_customer_id||undefined,note:`Future Basics sample deposit · quote v${q.version}`,
        tags:['future-basics-client-hub','sample-deposit',`client-${q.client_name.toLowerCase().replace(/[^a-z0-9]+/g,'-')}`],visibleToCustomer:true};
      const draft=requireNoUserErrors((await shopifyGraphql(DRAFT_ORDER_CREATE,{input})).draftOrderCreate).draftOrder;
      number=draft.name;url=draft.invoiceUrl;draftId=draft.id;
      if(q.contact_email){const sentDraft=requireNoUserErrors((await shopifyGraphql(DRAFT_INVOICE_SEND,{id:draft.id})).draftOrderInvoiceSend).draftOrder;url=sentDraft.invoiceUrl||url;sent=true}
    }catch(e){app.log.warn({err:e.message,quoteId},'sample deposit draft order not created; recorded for staff to send')}
  }
  const inv=(await pool.query(`insert into invoices(client_id,project_id,product_id,quote_id,number,amount_cents,currency,status,external_url,kind,shopify_draft_order_id,shopify_invoice_sent_at)
    values($1,$2,$3,$4,$5,$6,$7,'due',$8,'deposit',$9,case when $10 then now() end) on conflict(client_id,number) do update set status=invoices.status returning *`,
    [q.client_id,q.project_id,q.product_id,q.id,number,amount,q.currency,url,draftId,sent])).rows[0];
  await pool.query(`insert into activities(client_id,product_id,actor_id,type,summary,metadata) values($1,$2,$3,'commerce',$4,$5)`,[q.client_id,q.product_id,actorId,`Sample deposit invoice ${number} (${pct}% of quote v${q.version}) ${sent?'sent to the client':url?'created in Shopify':'recorded — send the payment link'}`,{invoiceId:inv.id,quoteId:q.id,pct}]);
  if(!sent)await pool.query(`insert into notifications(client_id,type,title,entity_type,entity_id) values($1,'deposit',$2,'product',$3)`,[q.client_id,`Send the sample deposit invoice for ${q.product_title} (${number}, ${(amount/100).toFixed(2)} ${q.currency}) — ${url?'the Shopify draft order is ready':'Shopify is not connected, so send it by hand'} and mark it paid when it lands`,q.product_id]);
  await notifyClientContact(q.client_id,{subject:`Sample deposit for ${q.product_title}`,title:'Your sample deposit',
    body:`<p>Thanks for accepting quote v${q.version} for <strong>${emailEscape(q.product_title)}</strong>. The next step is the sample deposit: <strong>${(amount/100).toFixed(2)} ${emailEscape(q.currency)}</strong> (${pct}% of the quote). Once it is paid, we sign the tech pack and the factory starts your sample.</p>${url?hubButton(url,'Pay the deposit'):`<p>We will send you the payment link shortly.</p>`}${hubButton(`${clientHubUrl}/`,'Open your hub')}`});
  return inv;
}
// A deposit landing (Shopify sync, the deposit sweep, or staff marking it paid) starts the sample.
async function depositPaid(invoice,actorId=null){
  if(invoice.kind!=='deposit'||!invoice.product_id)return;
  const p=(await pool.query('select title,client_id from products where id=$1',[invoice.product_id])).rows[0];if(!p)return;
  await flow(invoice.product_id,'deposit-paid',{actorId,note:invoice.number});
  await pool.query(`insert into notifications(client_id,type,title,entity_type,entity_id) values($1,'deposit',$2,'product',$3)`,[p.client_id,`Sample deposit ${invoice.number} paid for ${p.title} — sign the tech pack and send it to the factory`,invoice.product_id]);
  await notifyStaff(`Sample deposit paid — ${p.title}`,`<p>Deposit <strong>${emailEscape(invoice.number)}</strong> is paid. Sign the approved tech pack and send the factory its link.</p>${hubButton(`${workHubUrl}/tech-packs/${invoice.product_id}`,'Open the tech pack')}`);
}
async function setInvoiceStatus(invoiceId,status,actorId=null){
  const before=(await pool.query('select * from invoices where id=$1',[invoiceId])).rows[0];if(!before)return null;
  const row=(await pool.query(`update invoices set status=$2,paid_at=case when $2='paid' then coalesce(paid_at,now()) else null end where id=$1 returning *`,[invoiceId,status])).rows[0];
  if(status==='paid'&&before.status!=='paid')await depositPaid(row,actorId);
  return row;
}
// Staff record a payment that landed outside Shopify (bank transfer), or correct a status.
app.patch('/v1/admin/invoices/:id',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const status=String(req.body?.status||'');if(!['draft','due','paid','void'].includes(status))return reply.code(400).send({error:'Status must be draft, due, paid or void'});
  const row=await setInvoiceStatus(req.params.id,status,req.auth.sub);if(!row)return reply.code(404).send({error:'Invoice not found'});
  await pool.query(`insert into activities(client_id,product_id,actor_id,type,summary) values($1,$2,$3,'commerce',$4)`,[row.client_id,row.product_id,req.auth.sub,`Invoice ${row.number} marked ${status}`]);
  return row;
});
// Every few minutes: every invoice that has a Shopify draft order and is not settled is checked against the store, so a payment made there
// reaches the hub without anyone pressing sync: an accepted quote's invoice, a project's combined invoice and a sample deposit alike. It used
// to be deposits only, so any other invoice stayed "due" after the client paid it until someone ran the manual sync (Tools for Humanity's
// quote invoice, December 2026).
//   paid: the draft order's order is PAID in the store. A draft completed with money still owing (payment terms, a transfer not yet in) is
//         not paid; with no order to read, a COMPLETED draft is taken as paid, as before.
//   order: the least recently checked first (shopify_checked_at), so a long list of open invoices never keeps a new one waiting.
//   paid_at is the day the order was paid in the store, not the minute the check found it. A deposit landing starts the sample (depositPaid).
const draftOrderPaid=draft=>{const f=draft?.order?.displayFinancialStatus||null;return f?f==='PAID':draft?.status==='COMPLETED'};
async function runInvoiceSweep({limit=40}={}){
  if(!shopifyConfigured())return {checked:0,paid:0};
  const open=(await pool.query(`select * from invoices where status in ('draft','due') and shopify_draft_order_id is not null order by shopify_checked_at nulls first, created_at limit $1`,[limit])).rows;let paid=0;
  for(const inv of open){
    try{
      const draft=(await shopifyGraphql(DRAFT_ORDER_STATUS,{id:inv.shopify_draft_order_id})).draftOrder;
      if(!draft){await pool.query('update invoices set shopify_checked_at=now() where id=$1',[inv.id]);continue}
      const financial=draft.order?.displayFinancialStatus||null;
      await pool.query(`update invoices set external_url=coalesce($2,external_url),shopify_draft_order_status=$3,shopify_order_id=coalesce($4,shopify_order_id),shopify_financial_status=$5,shopify_checked_at=now() where id=$1`,
        [inv.id,draft.invoiceUrl||null,draft.status||null,draft.order?.id||null,financial]);
      if(!draftOrderPaid(draft))continue;
      await setInvoiceStatus(inv.id,'paid');paid++;
      if(draft.order?.processedAt)await pool.query('update invoices set paid_at=$2 where id=$1',[inv.id,draft.order.processedAt]);
      const got=await settleInvoiceAmount(inv,draft);
      if(inv.kind!=='deposit')await pool.query(`insert into activities(client_id,product_id,type,summary,metadata) values($1,$2,'commerce',$3,$4)`,
        [inv.client_id,inv.product_id,`Invoice ${inv.number} paid in Shopify${draft.order?.name?` (order ${draft.order.name})`:''}, found by the invoice check`,{invoiceId:inv.id,orderId:draft.order?.id||null,amountCents:got??inv.amount_cents}]).catch(()=>{});
    }catch(e){app.log.warn({err:e.message,invoiceId:inv.id},'invoice status not checked')}
  }
  // and the invoices marked paid before the store's total was read (by this check before it read totals, or by the manual sync): a few each
  // time, each once, in no fixed order so one that cannot be read never holds the others back
  let corrected=0;
  const unread=(await pool.query(`select * from invoices where status='paid' and shopify_draft_order_id is not null and shopify_total_checked_at is null order by random() limit $1`,[Math.min(limit,15)]).catch(()=>({rows:[]}))).rows;
  for(const inv of unread){
    try{
      const draft=(await shopifyGraphql(DRAFT_ORDER_STATUS,{id:inv.shopify_draft_order_id})).draftOrder;
      if(!draft||!draftOrderPaid(draft)){await pool.query('update invoices set shopify_total_checked_at=now() where id=$1',[inv.id]);continue}
      if((await settleInvoiceAmount(inv,draft))!=null)corrected++;
    }catch(e){app.log.warn({err:e.message,invoiceId:inv.id},'invoice total not checked')}
  }
  if(paid||corrected)app.log.info({checked:open.length,paid,corrected},'invoice check');
  return {checked:open.length,paid,corrected};
}
// A paid hub invoice is worth what its store order collected. The hub makes a draft order for the quote's full amount, and the draft can be
// changed in the store before the client pays (half now as a deposit), and the store adds tax and shipping at checkout. The invoice kept
// its first amount, so a $6,700 quote whose order collected a $3,642.47 deposit read "$6,700 paid, nothing outstanding" in the room
// (December 2026). When the store says what the order totalled and it differs, the invoice takes that amount, and the room's
// activity says so. Read once per invoice (shopify_total_checked_at). → the new amount in cents, or null when nothing changed.
const collectedCents=draft=>{const a=Number(draft?.order?.totalPriceSet?.shopMoney?.amount);return Number.isFinite(a)&&a>0?Math.round(a*100):null};
async function settleInvoiceAmount(inv,draft){
  const got=collectedCents(draft),was=Number(inv.amount_cents);
  await pool.query('update invoices set shopify_total_checked_at=now() where id=$1',[inv.id]);
  if(got==null||got===was)return null;
  await pool.query('update invoices set amount_cents=$2 where id=$1',[inv.id,got]);
  const usd=c=>`$${(c/100).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})}`;
  await pool.query(`insert into activities(client_id,product_id,type,summary,metadata) values($1,$2,'commerce',$3,$4)`,
    [inv.client_id,inv.product_id,`Invoice ${inv.number} is ${usd(got)}: what its store order${draft.order?.name?` ${draft.order.name}`:''} collected (it was drafted at ${usd(was)})`,{invoiceId:inv.id,orderId:draft.order?.id||null,amountCents:got,draftedCents:was}]).catch(()=>{});
  return got;
}
// the same check, now (the console and the journeys): { checked, paid }
app.post('/v1/admin/invoices/shopify-check',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  if(!shopifyConfigured())return reply.code(503).send({error:'Shopify is not connected'});
  return {ok:true,...(await runInvoiceSweep({limit:100}))};
});
app.post('/v1/admin/products/:id/shopify-draft-order',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const row=(await pool.query(`select q.*,p.title product_title,p.shopify_variant_id,p.client_id,p.project_id,c.name client_name,c.shopify_customer_id
    from quotes q join products p on p.id=q.product_id join clients c on c.id=p.client_id where q.id=$1 and p.id=$2`,[req.body?.quoteId,req.params.id])).rows[0];
  if(!row)return reply.code(404).send({error:'Quote not found'});
  if(row.status!=='accepted')return reply.code(409).send({error:`Quote v${row.version} is ${row.status} — only an accepted quote is invoiced`});
  if(row.shopify_draft_order_id)return reply.code(409).send({error:'This quote already has a Shopify draft order'});
  const deposit=(await pool.query(`select * from invoices where quote_id=$1 and kind='deposit' and status<>'void'`,[row.id])).rows[0];
  if(deposit&&deposit.status!=='paid')return reply.code(409).send({error:`The sample deposit ${deposit.number} is not paid yet — the balance is invoiced after it`});
  const unitCents=row.wholesale_cents||row.unit_cost_cents;
  // a variant line is priced through priceOverride; a custom (title-only) line only through originalUnitPriceWithCurrency
  const money=cents=>({amount:(Number(cents)/100).toFixed(2),currencyCode:row.currency});
  const line=row.shopify_variant_id?{variantId:row.shopify_variant_id,quantity:row.quantity,priceOverride:money(unitCents)}:{title:row.product_title,quantity:row.quantity,requiresShipping:true,originalUnitPriceWithCurrency:money(unitCents)};
  const lineItems=[line];
  if(Number(row.tooling_cents)>0)lineItems.push({title:`Tooling / setup — ${row.product_title}`,quantity:1,requiresShipping:false,originalUnitPriceWithCurrency:money(row.tooling_cents)});
  if(Number(row.freight_cents)>0)lineItems.push({title:`Freight — ${row.product_title}`,quantity:1,requiresShipping:false,originalUnitPriceWithCurrency:money(row.freight_cents)});
  const input={lineItems,email:req.body?.email||undefined,customerId:row.shopify_customer_id||undefined,
    // the balance after a sample deposit carries no tax, same as the deposit itself
    ...(deposit?{taxExempt:true,appliedDiscount:{title:`Sample deposit ${deposit.number} paid`,value:Number((deposit.amount_cents/100).toFixed(2)),valueType:'FIXED_AMOUNT'}}:{}),
    note:req.body?.note||`Future Basics client hub quote v${row.version}${deposit?' · balance after the sample deposit':''}`,tags:['future-basics-client-hub',`client-${row.client_name.toLowerCase().replace(/[^a-z0-9]+/g,'-')}`],visibleToCustomer:true};
  const result=requireNoUserErrors((await shopifyGraphql(DRAFT_ORDER_CREATE,{input})).draftOrderCreate),draft=result.draftOrder;
  const updated=(await pool.query(`update quotes set shopify_draft_order_id=$1,shopify_draft_order_name=$2,shopify_draft_order_status=$3,
    shopify_invoice_url=$4,shopify_synced_at=now() where id=$5 returning *`,[draft.id,draft.name,draft.status,draft.invoiceUrl,row.id])).rows[0];
  await pool.query(`insert into invoices(client_id,project_id,product_id,quote_id,number,amount_cents,currency,status,external_url,kind) values($1,$2,$3,$4,$5,$6,$7,'draft',$8,$9)
    on conflict(client_id,number) do update set project_id=excluded.project_id,product_id=excluded.product_id,quote_id=excluded.quote_id,
      amount_cents=excluded.amount_cents,currency=excluded.currency,status='draft',external_url=excluded.external_url,kind=excluded.kind`,
    [row.client_id,row.project_id,req.params.id,row.id,draft.name,quoteTotalCents(row)-Number(deposit?.amount_cents||0),row.currency,draft.invoiceUrl,deposit?'balance':'invoice']);
  await pool.query('insert into activities(client_id,product_id,actor_id,type,summary) values($1,$2,$3,$4,$5)',[row.client_id,req.params.id,req.auth.sub,'commerce',`Created Shopify draft order ${draft.name}`]);
  return updated;
});
app.post('/v1/admin/quotes/:id/send-shopify-invoice',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const quote=(await pool.query('select q.*,p.client_id,p.id product_id from quotes q join products p on p.id=q.product_id where q.id=$1',[req.params.id])).rows[0];
  if(!quote?.shopify_draft_order_id)return reply.code(400).send({error:'Create a Shopify draft order first'});
  const email=req.body?.subject||req.body?.message?{to:req.body?.to||undefined,subject:req.body?.subject||undefined,customMessage:req.body?.message||undefined}:undefined;
  const result=requireNoUserErrors((await shopifyGraphql(DRAFT_INVOICE_SEND,{id:quote.shopify_draft_order_id,email})).draftOrderInvoiceSend),draft=result.draftOrder;
  const updated=(await pool.query(`update quotes set shopify_draft_order_status=$1,shopify_invoice_url=$2,shopify_invoice_sent_at=now(),shopify_synced_at=now()
    where id=$3 returning *`,[draft.status,draft.invoiceUrl,quote.id])).rows[0];
  await pool.query(`update invoices set status='due',external_url=$1 where client_id=$2 and number=$3`,[draft.invoiceUrl,quote.client_id,draft.name]);
  await pool.query('insert into activities(client_id,product_id,actor_id,type,summary) values($1,$2,$3,$4,$5)',[quote.client_id,quote.product_id,req.auth.sub,'commerce',`Sent Shopify invoice ${draft.name}`]);
  return updated;
});
// Project draft-invoice roll-up: preview -> create one combined Shopify draft order -> send.
async function loadProjectInvoiceInputs(projectId,productIds){
  const project=(await pool.query(`select pr.*,c.name client_name,c.slug client_slug,c.shopify_customer_id,c.shopify_currency
    from projects pr join clients c on c.id=pr.client_id where pr.id=$1`,[projectId])).rows[0];
  if(!project)return {error:'Project not found',code:404};
  const products=(await pool.query(`select p.*,
      (select to_jsonb(pc) from product_configurations pc where pc.product_id=p.id) configuration,
      coalesce((select json_agg(json_build_object('min_quantity',pt.min_quantity,'max_quantity',pt.max_quantity,
        'unit_cost_cents',pt.unit_cost_cents,'wholesale_cents',pt.wholesale_cents,'duties_cents',pt.duties_cents,'srp_cents',pt.srp_cents,
        'setup_cents',pt.setup_cents,'freight_cents',pt.freight_cents,'lead_time_days',pt.lead_time_days) order by pt.min_quantity)
        from price_tiers pt where pt.product_id=p.id),'[]') price_tiers
      from products p where p.project_id=$1 and p.id=any($2::uuid[]) order by p.updated_at,p.title`,[project.id,productIds])).rows;
  const quotes=(await pool.query(`select q.* from quotes q join products p on p.id=q.product_id where p.project_id=$1`,[project.id])).rows;
  const currencies=[...new Set(products.map(p=>latestProductQuote(p.id,quotes)?.currency).filter(Boolean))];
  return {project,products,quotes,currencies,currency:currencies[0]||project.shopify_currency||'USD'};
}
app.post('/v1/admin/projects/:id/invoice-preview',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const productIds=Array.isArray(req.body?.productIds)?req.body.productIds.filter(Boolean):[];
  if(!productIds.length)return reply.code(400).send({error:'Select at least one product to invoice'});
  const ctx=await loadProjectInvoiceInputs(req.params.id,productIds);
  if(ctx.error)return reply.code(ctx.code).send({error:ctx.error});
  if(!ctx.products.length)return reply.code(400).send({error:'None of those products belong to this project'});
  if(ctx.currencies.length>1)return reply.code(400).send({error:`Selected products are quoted in different currencies (${ctx.currencies.join(', ')}). Invoice them separately.`});
  // the invoice stage: setup or freight comped (kept on the invoice at $0) and a discount (src/commercials.js)
  const {summary,skipped,amountCents,discount}=draftOrderLinesForProducts(ctx.products,ctx.quotes,ctx.currency,{comp:req.body?.comp,discount:req.body?.discount});
  return {projectId:ctx.project.id,projectName:ctx.project.name,clientName:ctx.project.client_name,
    hasCustomer:Boolean(ctx.project.shopify_customer_id),currency:ctx.currency,amountCents,discount,
    productCount:summary.length,lineItems:summary,skipped,
    estimatedCount:summary.filter(l=>l.estimated).length,noVariantCount:summary.filter(l=>!l.hasVariant).length};
});
app.post('/v1/admin/projects/:id/draft-invoice',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const productIds=Array.isArray(req.body?.productIds)?req.body.productIds.filter(Boolean):[];
  if(!productIds.length)return reply.code(400).send({error:'Select at least one product to invoice'});
  const ctx=await loadProjectInvoiceInputs(req.params.id,productIds);
  if(ctx.error)return reply.code(ctx.code).send({error:ctx.error});
  if(!ctx.products.length)return reply.code(400).send({error:'None of those products belong to this project'});
  if(ctx.project.archived_at||['archive','archived'].includes(ctx.project.status))return reply.code(409).send({error:'Restore this project before invoicing it'});
  if(ctx.currencies.length>1)return reply.code(400).send({error:`Selected products are quoted in different currencies (${ctx.currencies.join(', ')}). Invoice them separately.`});
  const {lineItems,summary,skipped,amountCents,discount,appliedDiscount}=draftOrderLinesForProducts(ctx.products,ctx.quotes,ctx.currency,{comp:req.body?.comp,discount:req.body?.discount});
  if(!lineItems.length)return reply.code(400).send({error:'None of the selected products have units and a wholesale price yet'});
  const input={lineItems,...(appliedDiscount?{appliedDiscount}:{}),customerId:ctx.project.shopify_customer_id||undefined,
    note:req.body?.note||`Future Basics — ${ctx.project.name} combined invoice`,
    tags:['future-basics-client-hub','fb-project-invoice',`client-${String(ctx.project.client_slug||ctx.project.client_name).toLowerCase().replace(/[^a-z0-9]+/g,'-')}`],visibleToCustomer:true};
  const result=requireNoUserErrors((await shopifyGraphql(DRAFT_ORDER_CREATE,{input})).draftOrderCreate),draft=result.draftOrder;
  const invoice=(await pool.query(`insert into invoices(client_id,project_id,number,amount_cents,currency,status,external_url,shopify_draft_order_id,shopify_draft_order_status,product_ids)
    values($1,$2,$3,$4,$5,'draft',$6,$7,$8,$9)
    on conflict(client_id,number) do update set project_id=excluded.project_id,amount_cents=excluded.amount_cents,currency=excluded.currency,
      status='draft',external_url=excluded.external_url,shopify_draft_order_id=excluded.shopify_draft_order_id,
      shopify_draft_order_status=excluded.shopify_draft_order_status,product_ids=excluded.product_ids returning *`,
    [ctx.project.client_id,ctx.project.id,draft.name,amountCents,ctx.currency,draft.invoiceUrl,draft.id,draft.status,ctx.products.filter(p=>summary.some(s=>s.productId===p.id)).map(p=>p.id)])).rows[0];
  const comped=summary.flatMap(l=>[l.setupComped?`setup on ${l.title}`:'',l.freightComped?`freight on ${l.title}`:''].filter(Boolean));
  await pool.query('insert into activities(client_id,actor_id,type,summary) values($1,$2,$3,$4)',[ctx.project.client_id,req.auth.sub,'commerce',`Created combined draft invoice ${draft.name} · ${summary.length} product${summary.length===1?'':'s'}${comped.length?` · comped ${comped.join(', ')}`:''}${discount?` · ${discount.label} −$${(discount.cents/100).toFixed(2)}`:''}`]);
  return reply.code(201).send({invoice,draftOrder:{id:draft.id,name:draft.name,status:draft.status,invoiceUrl:draft.invoiceUrl},
    lineItems:summary,skipped,amountCents,currency:ctx.currency});
});
app.post('/v1/admin/project-invoices/:invoiceId/send',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const invoice=(await pool.query('select * from invoices where id=$1',[req.params.invoiceId])).rows[0];
  if(!invoice||!invoice.shopify_draft_order_id)return reply.code(404).send({error:'Combined draft invoice not found'});
  const email=(req.body?.to||req.body?.subject||req.body?.message)?{to:req.body?.to||undefined,subject:req.body?.subject||undefined,customMessage:req.body?.message||undefined}:undefined;
  const result=requireNoUserErrors((await shopifyGraphql(DRAFT_INVOICE_SEND,{id:invoice.shopify_draft_order_id,email})).draftOrderInvoiceSend),draft=result.draftOrder;
  const updated=(await pool.query(`update invoices set status='due',external_url=coalesce($1,external_url),shopify_draft_order_status=$2,shopify_invoice_sent_at=now() where id=$3 returning *`,
    [draft.invoiceUrl,draft.status,invoice.id])).rows[0];
  await pool.query('insert into activities(client_id,actor_id,type,summary) values($1,$2,$3,$4)',[invoice.client_id,req.auth.sub,'commerce',`Sent combined invoice ${draft.name||invoice.number}`]);
  return updated;
});
app.post('/v1/admin/shopify/sync-commerce',{preHandler:[authenticate,adminOnly]},async(req)=>{
  const quotes=(await pool.query('select q.*,p.client_id,p.id product_id from quotes q join products p on p.id=q.product_id where q.shopify_draft_order_id is not null')).rows;
  const synced=[];
  for(const quote of quotes){
    const draft=(await shopifyGraphql(DRAFT_ORDER_STATUS,{id:quote.shopify_draft_order_id})).draftOrder;if(!draft)continue;
    const financial=draft.order?.displayFinancialStatus||null,fulfillment=draft.order?.displayFulfillmentStatus||null;
    await pool.query(`update quotes set shopify_draft_order_status=$1,shopify_invoice_url=$2,shopify_order_id=$3,shopify_financial_status=$4,
      shopify_fulfillment_status=$5,shopify_synced_at=now() where id=$6`,[draft.status,draft.invoiceUrl,draft.order?.id||null,financial,fulfillment,quote.id]);
    const invoiceStatus=financial==='PAID'?'paid':draft.status==='INVOICE_SENT'?'due':draft.status==='COMPLETED'?'paid':'draft';
    await pool.query(`update invoices set status=$1,external_url=coalesce($2,external_url),shopify_order_id=coalesce($5,shopify_order_id),paid_at=case when $1='paid' then coalesce(paid_at,now()) else null end where client_id=$3 and number=$4 and kind<>'deposit'`,[invoiceStatus,draft.invoiceUrl,quote.client_id,draft.name,draft.order?.id||null]);
    synced.push({quoteId:quote.id,draftOrder:draft.name,status:draft.status,financialStatus:financial,fulfillmentStatus:fulfillment});
  }
  const projectInvoices=(await pool.query(`select * from invoices where shopify_draft_order_id is not null and (quote_id is null or kind='deposit')`)).rows;
  const syncedInvoices=[];
  for(const invoice of projectInvoices){
    const draft=(await shopifyGraphql(DRAFT_ORDER_STATUS,{id:invoice.shopify_draft_order_id})).draftOrder;if(!draft)continue;
    const financial=draft.order?.displayFinancialStatus||null;
    const invoiceStatus=financial==='PAID'?'paid':draft.status==='INVOICE_SENT'?'due':draft.status==='COMPLETED'?'paid':invoice.status==='due'?'due':'draft';
    await pool.query(`update invoices set external_url=coalesce($1,external_url),shopify_draft_order_status=$2,
      shopify_order_id=$3,shopify_financial_status=$4 where id=$5`,[draft.invoiceUrl,draft.status,draft.order?.id||null,financial,invoice.id]);
    if(invoiceStatus!==invoice.status)await setInvoiceStatus(invoice.id,invoiceStatus,req.auth.sub);
    syncedInvoices.push({invoiceId:invoice.id,draftOrder:draft.name,status:draft.status,financialStatus:financial});
  }
  return {count:synced.length+syncedInvoices.length,quotes:synced,projectInvoices:syncedInvoices,syncedAt:new Date().toISOString()};
});
app.post('/v1/admin/products/:id/approvals',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const {title,kind='artwork',version='v1',notes,assetVersionId}=req.body||{};
  if(!title?.trim())return reply.code(400).send({error:'Approval title required'});
  let linked=null;
  if(assetVersionId){linked=(await pool.query(`select av.*,a.name asset_name,a.product_id from asset_versions av join assets a on a.id=av.asset_id
    where av.id=$1 and a.product_id=$2`,[assetVersionId,req.params.id])).rows[0];if(!linked)return reply.code(400).send({error:'Select an asset version from this product'});}
  const approval=(await pool.query(`insert into approvals(product_id,requested_by,title,kind,version,notes,asset_version_id)
    values($1,$2,$3,$4,$5,$6,$7) returning *`,[req.params.id,req.auth.sub,title,kind,linked?`v${linked.version}`:version,notes||null,linked?.id||null])).rows[0];
  const product=(await pool.query('select client_id,title from products where id=$1',[req.params.id])).rows[0];
  await pool.query('insert into notifications(client_id,type,title,entity_type,entity_id) values($1,$2,$3,$4,$5)',[product.client_id,'approval-request',`Approval requested: ${linked?linked.asset_name+' v'+linked.version:title}`,'approval',approval.id]);
  await pool.query('insert into activities(client_id,product_id,actor_id,type,summary) values($1,$2,$3,$4,$5)',[product.client_id,req.params.id,req.auth.sub,'approval',`Requested approval${linked?' for '+linked.asset_name+' v'+linked.version:''}`]);
  if(approval.kind==='sample')await flow(req.params.id,'sample-posted',{actorId:req.auth.sub});
  await notifyClientContact(product.client_id,{subject:`${approval.kind==='sample'?'Your sample is ready to review':'Approval needed'} — ${product.title}`,title:approval.kind==='sample'?'Your sample is ready to review':'Something needs your approval',
    body:`<p>${approval.kind==='sample'?`The sample for <strong>${emailEscape(product.title)}</strong> is ready. Look at the photos and notes, then approve it or ask for changes.`:`<strong>${emailEscape(linked?`${linked.asset_name} v${linked.version}`:title)}</strong> for ${emailEscape(product.title)} is waiting for your approval.`}</p>${notes?`<p style="padding:14px 16px;border-left:3px solid #4bff9a;background:#f5f5f2;white-space:pre-wrap">${emailEscape(notes)}</p>`:''}${hubButton(`${clientHubUrl}/`,'Review it in your hub')}`});
  return reply.code(201).send(approval);
});
app.post('/v1/admin/clients/:id/invoices',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const {number,amountCents,status='due',dueDate,externalUrl,projectId}=req.body||{};
  if(projectId&&!(await pool.query('select 1 from projects where id=$1 and client_id=$2',[projectId,req.params.id])).rowCount)return reply.code(400).send({error:'Project does not belong to this client'});
  return reply.code(201).send((await pool.query(`insert into invoices(client_id,project_id,number,amount_cents,status,due_date,external_url)
    values($1,$2,$3,$4,$5,$6,$7) returning *`,[req.params.id,projectId||null,number,amountCents,status,dueDate||null,externalUrl||null])).rows[0]);
});
app.get('/v1/invoices/:id/download',{preHandler:authenticate},async(req,reply)=>{
  const row=(await pool.query(`select i.*,c.name client_name,pr.name project_name,p.title product_title,q.version quote_version from invoices i join clients c on c.id=i.client_id
    left join projects pr on pr.id=i.project_id left join products p on p.id=i.product_id left join quotes q on q.id=i.quote_id where i.id=$1`,[req.params.id])).rows[0];
  if(!row||(req.auth.role!=='admin'&&row.client_id!==req.auth.clientId))return reply.code(404).send({error:'Invoice not found'});
  const safeNumber=String(row.number||'invoice').replace(/[^a-zA-Z0-9_-]/g,'-');
  // Every invoice a person downloads, on the work console or the hub, is the Future Basics invoice on the brand letterhead (src/money-pdf.js).
  const issued=new Date(row.created_at).toISOString().slice(0,10),due=row.due_date?new Date(row.due_date).toISOString().slice(0,10):issued,days=Math.max(0,Math.round((Date.parse(due)-Date.parse(issued))/86400000));
  const what=row.kind==='deposit'?`Sample deposit${row.product_title?` - ${row.product_title}${row.quote_version?` (quote v${row.quote_version})`:''}`:''}`:row.product_title?`Development and production - ${row.product_title}`:row.project_name?`Project invoice - ${row.project_name}`:'Project invoice';
  const settings={instructions:String(((await getSetting('moneyPayment').catch(()=>null))||{}).instructions||'')};
  const pdf=await moneyInvoicePdf({number:row.number,company:row.client_name,address:'',contact_name:'',contact_email:'',issued_on:issued,terms:days?`Net ${days}`:'Due on receipt',due_on:due,lines:[{description:what,qty:1,rateCents:Number(row.amount_cents)}],tax_rate:0,tax_cents:0,subtotal_cents:Number(row.amount_cents),total_cents:Number(row.amount_cents),credits:[],due_now_label:'Total due',due_now_cents:null,notes:row.project_name&&row.product_title?`Project: ${row.project_name}`:'',currency:row.currency||'USD',status:row.status,pay_url:row.external_url||''},settings,{state:row.status==='paid'?'paid':row.status});
  return reply.type('application/pdf').header('content-disposition',pdfDisposition(pdfName(row.client_name,`Invoice ${safeNumber}`),{inline:false})).send(pdf);
});
// The receipt for a paid invoice (src/receipt-pdf.js), on the same letterhead as the invoice: the same line, and the payment (when Shopify took it,
// with its order number, or when staff recorded it). The client downloads it from the hub; staff download it, or email it with the PDF attached.
async function hubReceipt(id){
  if(!UUID_RE.test(String(id||'')))return null;
  const row=(await pool.query(`select i.*,c.name client_name,c.contact_name,c.contact_email,pr.name project_name,p.title product_title,q.version quote_version from invoices i join clients c on c.id=i.client_id
    left join projects pr on pr.id=i.project_id left join products p on p.id=i.product_id left join quotes q on q.id=i.quote_id where i.id=$1`,[id])).rows[0];if(!row)return null;
  const pay=row.shopify_order_id?(await pool.query('select paid_at,shopify_order_name,amount_cents from payments where shopify_order_id=$1 limit 1',[row.shopify_order_id])).rows[0]:null;
  const what=row.kind==='deposit'?`Sample deposit${row.product_title?` - ${row.product_title}${row.quote_version?` (quote v${row.quote_version})`:''}`:''}`:row.product_title?`Development and production - ${row.product_title}`:row.project_name?`Project invoice - ${row.project_name}`:'Project invoice';
  const amount=Number(row.amount_cents),viaShopify=Boolean(row.shopify_order_id||pay||row.shopify_financial_status==='PAID');
  const input={invoiceNumber:row.number,company:row.client_name,contactName:row.contact_name||'',contactEmail:row.contact_email||'',address:'',issuedOn:new Date(row.created_at).toISOString().slice(0,10),currency:row.currency||'USD',
    lines:[{description:what,qty:1,rateCents:amount}],subtotalCents:amount,taxCents:0,totalCents:amount,credits:[],notes:row.project_name&&row.product_title?`Project: ${row.project_name}`:'',
    payments:row.status==='paid'?[{paidOn:(pay?.paid_at||row.paid_at)?new Date(pay?.paid_at||row.paid_at).toISOString().slice(0,10):null,method:viaShopify?'shopify':'other',reference:pay?.shopify_order_name||'',amountCents:amount}]:[]};
  return {row,input};
}
app.get('/v1/invoices/:id/receipt.pdf',{preHandler:authenticate},async(req,reply)=>{
  const r=await hubReceipt(req.params.id);
  if(!r||(req.auth.role!=='admin'&&r.row.client_id!==req.auth.clientId))return reply.code(404).send({error:'Invoice not found'});
  if(r.row.status!=='paid')return reply.code(409).send({error:'The receipt is ready once the invoice is paid'});
  return reply.type('application/pdf').header('content-disposition',pdfDisposition(receiptEmail(r.input).filename,{inline:false})).send(await receiptPdf(r.input));
});
app.post('/v1/admin/invoices/:id/receipt',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const r=await hubReceipt(req.params.id);if(!r)return reply.code(404).send({error:'Invoice not found'});
  if(r.row.status!=='paid')return reply.code(409).send({error:'The receipt is ready once the invoice is paid'});
  const to=String(req.body?.to||r.row.contact_email||'').trim().toLowerCase().slice(0,200),message=String(req.body?.message??'').trim().slice(0,1500);
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to))return reply.code(422).send({error:'The room has no contact email: type where to send the receipt'});
  const staff=(await pool.query('select email from users where id=$1',[req.auth.sub]).catch(()=>({rows:[]}))).rows[0];
  const e=receiptEmail(r.input,{message,esc:emailEscape}),pdf=await receiptPdf(r.input);
  const sent=await sendHubEmail({to,subject:e.subject,html:hubEmailShell('Payment received',e.body),replyTo:staff?.email||undefined,attachments:[{filename:e.filename,content:pdf}]});
  if(!sent)return reply.code(503).send({error:'The receipt could not be emailed: email is not set up on this server'});
  const row=(await pool.query('update invoices set receipt_sent_at=now(),receipt_sent_to=$2 where id=$1 returning *',[r.row.id,to])).rows[0];
  await pool.query(`insert into activities(client_id,product_id,actor_id,type,summary) values($1,$2,$3,'commerce',$4)`,[r.row.client_id,r.row.product_id,req.auth.sub,`Receipt for invoice ${r.row.number} sent to ${to}`]).catch(()=>{});
  return {invoice:row,sentTo:to};
});

app.get('/v1/projects/:id/share.pdf',{preHandler:authenticate},async(req,reply)=>{
  const project=(await pool.query(`select pr.*,c.name client_name,c.status client_status,c.archived_at client_archived_at
    from projects pr join clients c on c.id=pr.client_id where pr.id=$1`,[req.params.id])).rows[0];
  if(!project||(req.auth.role!=='admin'&&project.client_id!==req.auth.clientId))return reply.code(404).send({error:'Project not found'});
  if(req.auth.role!=='admin'&&(project.archived_at||project.client_archived_at||['archive','archived'].includes(project.status)||['archive','archived'].includes(project.client_status)))return reply.code(404).send({error:'Project not found'});
  const [products,quotes]=await Promise.all([
    pool.query(`select p.*,
      (select to_jsonb(pc) from product_configurations pc where pc.product_id=p.id) configuration,
      coalesce((select json_agg(json_build_object('min_quantity',pt.min_quantity,'max_quantity',pt.max_quantity,
        'wholesale_cents',pt.wholesale_cents,'duties_cents',pt.duties_cents,'srp_cents',pt.srp_cents,'setup_cents',pt.setup_cents,
        'freight_cents',pt.freight_cents,'lead_time_days',pt.lead_time_days) order by pt.min_quantity)
        from price_tiers pt where pt.product_id=p.id),'[]') price_tiers
      from products p where p.project_id=$1 order by p.updated_at,p.title`,[project.id]),
    pool.query(`select q.* from quotes q join products p on p.id=q.product_id where p.project_id=$1 order by q.version desc`,[project.id])
  ]);
  const filename=`${intakeSlug(project.client_name)}-${intakeSlug(project.name)}-collection.pdf`;
  const pdf=await projectCollectionPdf({id:project.client_id,name:project.client_name},project,products.rows,quotes.rows);
  return reply.type('application/pdf').header('content-disposition',`attachment; filename="${filename}"`).send(pdf);
});

// Everything waiting on the client right now, newest first: a published tech pack version to approve (or send back), the latest
// quote to accept or decline, a sample or artwork to approve, an invoice to pay. The hub shows these as one "Waiting on you" list.
async function clientWaiting(clientId,{products,quotes,approvals,invoices}){
  const all=new Map(products.map(p=>[p.id,p])),live=new Map(products.filter(p=>!p.completed_at).map(p=>[p.id,p])),out=[];
  const packs=(await pool.query(`select product_id,version,verification,published_at from tech_packs where client_id=$1 and published_at is not null`,[clientId])).rows;
  for(const tp of packs){const p=live.get(tp.product_id);if(!p)continue;const v=normalizeVerification(tp.verification,tp.version);if(v.clientSign||v.changes)continue;
    out.push({kind:'tech-pack',id:`tp-${tp.product_id}`,productId:p.id,projectId:p.project_id,title:`Approve tech pack v${tp.version}`,product:p.title,at:tp.published_at,href:`/tech-packs/${p.id}#sign`})}
  // their own pack that they started and have not sent to us yet: it waits on them, so it shows here until they submit it
  const drafts=(await pool.query(`select product_id,updated_at from tech_packs where client_id=$1 and initiated_by='client' and status='draft' and submitted_at is null and published_at is null`,[clientId])).rows;
  for(const d of drafts){const p=live.get(d.product_id);if(!p)continue;
    out.push({kind:'draft',id:`draft-${p.id}`,productId:p.id,projectId:p.project_id,title:'Finish your tech pack and send it to us',product:p.title,at:d.updated_at,href:`/tech-packs/${p.id}`})}
  const latest=new Map();for(const q of quotes)if(!latest.has(q.product_id)||q.version>latest.get(q.product_id).version)latest.set(q.product_id,q);
  for(const q of latest.values()){const p=live.get(q.product_id);if(!p||q.status!=='issued')continue;if(!quoteReadiness(p,p.configuration||null,q).ready)continue;
    const total=Number(q.quantity||0)*Number(q.wholesale_cents||q.unit_cost_cents||0)+Number(q.tooling_cents||0)+Number(q.freight_cents||0);
    out.push({kind:'quote',id:q.id,productId:p.id,projectId:p.project_id,title:`Accept quote v${q.version}`,product:p.title,at:q.created_at,quantity:q.quantity,unitCents:q.wholesale_cents||q.unit_cost_cents,totalCents:total,depositPct:q.deposit_pct??null})}
  for(const a of approvals){const p=live.get(a.product_id);if(!p)continue;
    out.push({kind:'approval',id:a.id,productId:p.id,projectId:p.project_id,title:a.kind==='sample'?`Approve the sample`:`Approve ${a.asset_name?`${a.asset_name} v${a.asset_version}`:a.title}`,product:p.title,at:a.requested_at,notes:a.notes||null,assetVersionId:a.asset_version_id||null,approvalKind:a.kind})}
  for(const i of invoices){if(i.status!=='due')continue;
    out.push({kind:'invoice',id:i.id,productId:i.product_id||null,projectId:i.project_id||null,title:`Pay ${i.kind==='deposit'?'the sample deposit':'invoice'} ${i.number}`,product:all.get(i.product_id)?.title||null,at:i.created_at,amountCents:i.amount_cents,payUrl:i.external_url||null})}
  return out.sort((a,b)=>new Date(b.at)-new Date(a.at));
}
app.get('/v1/dashboard', { preHandler: authenticate }, async (req,reply) => {
  const id = req.auth.clientId;
  const workspace=(await pool.query('select status,archived_at from clients where id=$1',[id])).rows[0];
  if(!workspace||workspace.archived_at||['archive','archived'].includes(workspace.status))return reply.code(404).send({error:'Client workspace not found'});
  const [requests, invoices, projects, projectMessages, projectFiles, productComments, products, quotes, approvals, activities] = await Promise.all([
    pool.query('select * from requests where client_id=$1 order by created_at desc', [id]),
    pool.query('select * from invoices where client_id=$1 order by due_date desc nulls last', [id]),
    pool.query(`select pr.*,(select count(*)::int from products p where p.project_id=pr.id) product_count,${SW_BUILD_JSON} build
      from projects pr where client_id=$1 and pr.archived_at is null and pr.status not in ('archive','archived') order by updated_at desc`, [id]),
    pool.query(`select pm.*,coalesce(u.name,u.email,case when pm.author_role='admin' then 'Future Basics' else c.name end) author_name
      from project_messages pm left join users u on u.id=pm.author_id join clients c on c.id=pm.client_id
      where pm.client_id=$1 order by pm.created_at`,[id]),
    pool.query(`select pf.*,coalesce(u.name,u.email,case when pf.uploader_role='admin' then 'Future Basics' else c.name end) uploader_name
      from project_files pf left join users u on u.id=pf.uploader_id join clients c on c.id=pf.client_id
      where pf.client_id=$1 order by pf.created_at desc`,[id]),
    pool.query(`select co.*,p.project_id,p.title product_title,
      coalesce(u.name,u.email,case when co.author_role='admin' then 'Future Basics' else c.name end) author_name
      from comments co join products p on p.id=co.product_id left join users u on u.id=co.author_id join clients c on c.id=co.client_id
      where co.client_id=$1 and co.visibility='client' order by co.created_at`,[id]),
    pool.query(`select p.*,
      (select tp.version from tech_packs tp where tp.product_id=p.id and tp.published_at is not null) tech_pack_version,
      (select tp.published_at from tech_packs tp where tp.product_id=p.id and tp.published_at is not null) tech_pack_published_at,
      (select json_build_object('status',tp.status,'initiated_by',tp.initiated_by,'submitted_at',tp.submitted_at,'version',tp.version,'published_at',tp.published_at,'client_signed',(tp.verification->'clientSign'->>'name') is not null,'brand_signed',(tp.verification->'brandSign'->>'name') is not null,'factory_signed',(tp.verification->'factorySign'->>'name') is not null,'locked_at',tp.locked_at,'quote_waiting',exists(select 1 from tech_pack_shares qs where qs.tech_pack_id=tp.id and qs.assigned and qs.kind='quote' and qs.revoked_at is null and qs.waived_at is null and (qs.expires_at is null or qs.expires_at>now()) and not exists(select 1 from factory_quotes fq where fq.share_id=qs.id))) from tech_packs tp where tp.product_id=p.id) tech_pack,
      ${HAS_RENDERING_SQL},
      (select pc.moq from product_configurations pc where pc.product_id=p.id) moq,
      (select to_jsonb(pc) from product_configurations pc where pc.product_id=p.id) configuration,
      (select pt.wholesale_cents from price_tiers pt where pt.product_id=p.id order by pt.min_quantity limit 1) wholesale_cents,
      (select pt.srp_cents from price_tiers pt where pt.product_id=p.id order by pt.min_quantity limit 1) srp_cents,
      coalesce((select json_agg(json_build_object('id',pt.id,'product_id',pt.product_id,'min_quantity',pt.min_quantity,
        'max_quantity',pt.max_quantity,'wholesale_cents',pt.wholesale_cents,'duties_cents',pt.duties_cents,'srp_cents',pt.srp_cents,
        'setup_cents',pt.setup_cents,'freight_cents',pt.freight_cents,
        'lead_time_days',pt.lead_time_days,'notes',pt.notes) order by pt.min_quantity)
        from price_tiers pt where pt.product_id=p.id),'[]') price_tiers,
      coalesce(json_agg(m order by m.sort_order) filter(where m.id is not null),'[]') milestones
      from products p left join milestones m on m.product_id=p.id where p.client_id=$1
      and not exists(select 1 from projects archived_project where archived_project.id=p.project_id
        and (archived_project.archived_at is not null or archived_project.status in ('archive','archived')))
      group by p.id order by p.updated_at desc`, [id]),
    pool.query(`select q.* from quotes q join products p on p.id=q.product_id where p.client_id=$1 order by q.created_at desc`,[id]),
    pool.query(`select a.*,p.title product_title,av.version asset_version,ast.name asset_name from approvals a
      join products p on p.id=a.product_id left join asset_versions av on av.id=a.asset_version_id left join assets ast on ast.id=av.asset_id
      where p.client_id=$1 and a.status='pending'
      and not exists(select 1 from projects archived_project where archived_project.id=p.project_id
        and (archived_project.archived_at is not null or archived_project.status in ('archive','archived')))
      order by a.requested_at`, [id]),
    pool.query('select * from activities where client_id=$1 order by created_at desc limit 50', [id])
  ]);
  const waiting=await clientWaiting(id,{products:products.rows,quotes:quotes.rows,approvals:approvals.rows,invoices:invoices.rows});
  // their agreements (contracts for digital work): shown in the hub, and the ones that need the signer's attention join "Waiting on you"
  // order quotes sent to the room and not answered yet: they wait on the client, with their lines
  for(const q of (await pool.query(`select * from order_quotes where client_id=$1 and status='sent' order by sent_at`,[id]).catch(()=>({rows:[]}))).rows)
    waiting.push({kind:'order-quote',id:q.id,number:q.number,title:`Accept quote ${q.number}`,product:q.title||'Your order',at:q.sent_at,totalCents:Number(q.total_cents),lines:(q.lines||[]).map(l=>({title:l.title,quantity:l.quantity,sizes:l.sizes||{},unitCents:l.unitCents,totalCents:l.totalCents})),extras:q.extras||[],notes:q.notes||'',validUntil:q.valid_until?new Date(q.valid_until).toISOString().slice(0,10):null,terms:termsOf(q),termsText:QUOTE_TERMS[termsOf(q)]});
  const agreements=await contracts.hubContracts({clientId:id,userId:req.auth.sub,preview:Boolean(req.auth.preview)}).catch(e=>{app.log.warn({err:e.message},'hub agreements failed');return []});
  // invoices from Money addressed to this client that are not part of an agreement (those show under their agreement): sent or paid, never drafts
  const moneyInvoices=(await pool.query(`select i.id,i.number,i.status,i.total_cents,i.currency,i.issued_on,i.due_on,i.pay_url,i.notes,coalesce((select sum(p.amount_cents) from money_payments p where p.invoice_id=i.id),0)::bigint paid_cents
      from money_invoices i where i.client_id=$1 and i.contract_id is null and i.status in ('sent','paid') order by i.issued_on desc limit 30`,[id]).catch(()=>({rows:[]}))).rows
    .map(i=>{const paid=i.status==='paid'||Number(i.paid_cents)>=Number(i.total_cents);return {id:i.id,number:i.number,status:paid?'paid':'due',totalCents:Number(i.total_cents),currency:i.currency,issuedOn:i.issued_on,dueOn:i.due_on,payUrl:paid?'':i.pay_url||''}});
  for(const a of agreements)if(a.needs&&a.link)waiting.push({kind:'contract',id:`ct-${a.id}`,needs:a.needs,title:a.needs==='sign'?`Sign ${a.title}`:'Add your payment details',product:a.title,at:a.needs==='sign'?a.sentAt:a.executedAt||a.sentAt,href:a.link,totalCents:a.totalCents,summary:a.summary,rates:a.rates||null,number:a.number});
  // a new client's details are asked for first (the hub also opens the form on their first visit)
  if(!req.auth.preview&&(await pool.query(`select 1 from clients where id=$1 and onboarding_status='pending'`,[id])).rowCount)waiting.push({kind:'onboarding',id:'onboarding',title:'Finish setting up your account',product:'Your account',at:new Date().toISOString()});
  waiting.sort((a,b)=>new Date(b.at)-new Date(a.at));
  // tasks on a project (a go-live checklist): both sides, so the project shows where things stand; the client's own open ones also go under Needs attention
  const me=UUID_RE.test(String(req.auth.sub||''))?req.auth.sub:null;
  const projectTasks=(await pool.query(`select a.id,a.project_id,a.title,a.notes,a.status,a.due,a.assignee_fb,a.assignee_id,a.source,a.done_at,coalesce(nullif(u.name,''),split_part(u.email,'@',1)) assignee_name
    from work_assignments a left join users u on u.id=a.assignee_id join projects pr on pr.id=a.project_id and pr.archived_at is null
    where a.client_id=$1 and a.project_id is not null order by a.assignee_fb, a.created_at`,[id]).catch(()=>({rows:[]}))).rows
    .map(t=>({id:t.id,projectId:t.project_id,title:t.title,notes:t.notes,status:t.status,done:t.status==='done',due:t.due?new Date(t.due).toISOString().slice(0,10):'',who:t.assignee_fb?'fb':'client',assigneeName:t.assignee_fb?'Future Basics':t.assignee_name||'',mine:!t.assignee_fb&&(!t.assignee_id||t.assignee_id===me)}));
  // files sent to the room and put in one of its projects: shown in that project's files, as far as the client may see them (what they sent, or what staff shared)
  const projectRoomFiles = (await pool.query(`select rf.id,rf.project_id,rf.product_id,rf.original_name,rf.size_bytes,rf.mime_type,rf.created_at,rf.uploader_role,rf.note,coalesce(nullif(u.name,''),u.email,case when rf.uploader_role='admin' then 'Future Basics' else c.name end) uploader_name
    from room_files rf left join users u on u.id=rf.uploader_id join clients c on c.id=rf.client_id where rf.client_id=$1 and rf.project_id is not null and (rf.uploader_role='client' or rf.client_visible) and coalesce(rf.purpose,'')<>'tax-form' order by rf.created_at desc`, [id])).rows;
  return { projectRoomFiles, requests: requests.rows, invoices: invoices.rows, projects: projects.rows.map(withSoftware),projectFinancials:projectFinancialRollups(projects.rows,products.rows,quotes.rows,invoices.rows),projectMessages: projectMessages.rows,projectFiles:projectFiles.rows,
    productComments:productComments.rows, products: products.rows.map(withRendering),
    approvals: approvals.rows, activities: activities.rows, waiting, agreements, moneyInvoices,
    actions: [
      ...approvals.rows.map(a=>({type:'approval',id:a.id,title:'Approve '+a.product_title+' — '+(a.asset_name?`${a.asset_name} v${a.asset_version}`:a.title),due:null})),
      ...invoices.rows.filter(x=>x.status==='due').map(x=>({type:'invoice',id:x.id,title:'Invoice '+x.number+' due',due:x.due_date})),
      ...projectTasks.filter(t=>t.mine&&!t.done).map(t=>({type:'to do',id:t.id,title:t.title,due:t.due||null,projectId:t.projectId,task:true}))
    ], projectTasks };
});

// A project's thread as the client sees it: names written for a reader (our staff are "Future Basics", a client's own people go by name), files attached
// to their messages, and what was said about the project's products folded in as tagged messages.
app.get('/v1/projects/:id/thread',{preHandler:authenticate},async(req,reply)=>{
  if(!UUID_RE.test(String(req.params.id)))return reply.code(404).send({error:'Project not found'});
  const project=(await pool.query(`select id,name from projects where id=$1 and client_id=$2 and archived_at is null`,[req.params.id,req.auth.clientId])).rows[0];
  if(!project)return reply.code(404).send({error:'Project not found'});
  const [msgs,files,comments]=await Promise.all([
    pool.query(`select pm.id,pm.author_role,pm.body,pm.reply_to_id,pm.created_at,
        case when pm.author_role='admin' then coalesce(nullif(u.name,''),'Future Basics') else coalesce(nullif(u.name,''),u.email,c.name) end author_name
      from project_messages pm left join users u on u.id=pm.author_id join clients c on c.id=pm.client_id where pm.project_id=$1 and pm.client_id=$2 order by pm.created_at desc limit 200`,[project.id,req.auth.clientId]),
    pool.query(`select id,message_id,original_name,size_bytes from project_files where project_id=$1 and client_id=$2 and message_id is not null`,[project.id,req.auth.clientId]),
    pool.query(`select cm.id,cm.author_role,cm.body,cm.created_at,p.title product_title,
        case when cm.author_role='admin' then coalesce(nullif(u.name,''),'Future Basics') else coalesce(nullif(u.name,''),u.email) end author_name
      from comments cm join products p on p.id=cm.product_id left join users u on u.id=cm.author_id where p.project_id=$1 and cm.client_id=$2 and cm.visibility='client' order by cm.created_at desc limit 100`,[project.id,req.auth.clientId])
  ]);
  const messages=[...msgs.rows.reverse().map(m=>({...m,files:files.rows.filter(f=>f.message_id===m.id)})),
    ...comments.rows.reverse().map(c=>({id:c.id,author_role:c.author_role,author_name:c.author_name,body:c.body,created_at:c.created_at,reply_to_id:null,files:[],tag:`About ${c.product_title}`,noReply:true}))]
    .sort((a,b)=>new Date(a.created_at)-new Date(b.created_at));
  return {project:{id:project.id,name:project.name},messages,events:[]};
});
app.post('/v1/projects/:id/messages',{preHandler:authenticate},async(req,reply)=>{
  const body=String(req.body?.body||'').trim(),replyToId=req.body?.replyToId||null;if(!body)return reply.code(400).send({error:'Message required'});
  const project=(await pool.query(`select id,client_id,name from projects where id=$1 and client_id=$2
    and archived_at is null and status not in ('archive','archived')`,[req.params.id,req.auth.clientId])).rows[0];
  if(!project)return reply.code(404).send({error:'Project not found'});
  const role=req.auth.role==='admin'?'admin':'client';
  if(replyToId&&!(await pool.query('select 1 from project_messages where id=$1 and project_id=$2',[replyToId,project.id])).rowCount)return reply.code(400).send({error:'Reply target is not in this project'});
  const message=(await pool.query(`insert into project_messages(project_id,client_id,author_id,author_role,body,reply_to_id)
    values($1,$2,$3,$4,$5,$6) returning *`,[project.id,project.client_id,req.auth.sub,role,body.slice(0,5000),replyToId])).rows[0];
  await pool.query('update projects set updated_at=now() where id=$1',[project.id]);
  if(role==='client'&&!req.auth.preview){
    const recent=(await pool.query(`select 1 from notifications where entity_type='project' and entity_id=$1 and type='client-project-message' and created_at > now() - interval '30 minutes'`,[project.id]).catch(()=>({rowCount:0}))).rowCount;
    const who=(await pool.query(`select c.name client_name, coalesce(nullif(u.name,''), u.email) author from clients c left join users u on u.id=$2 where c.id=$1`,[project.client_id,req.auth.sub])).rows[0]||{};
    // the console's notice is written before the answer goes back: left to the email (which is not waited for), it could land after staff
    // had opened the conversation, and stay unread on a thread they had read
    await pool.query(`insert into notifications(client_id,type,title,entity_type,entity_id) values($1,'client-project-message',$2,'project',$3)`,[project.client_id,`Client replied in ${project.name}`,project.id]).catch(e=>app.log.warn({err:e.message,projectId:project.id},'client message notice not written'));
    if(!recent)notifyRoomStaff(project.client_id,{subject:`${who.client_name||'A client'} wrote in ${project.name}`,
      body:`<p><strong>${emailEscape(who.author||'Someone')}</strong> at <strong>${emailEscape(who.client_name||'')}</strong> wrote in <strong>${emailEscape(project.name)}</strong>:</p><p style="white-space:pre-wrap">${emailEscape(body.slice(0,3000))}</p><p style="font-size:12px;color:#717177">More messages in this project in the next 30 minutes are in the console, not emailed again.</p>`,
      link:`${workHubUrl}/clients/${project.client_id}#project=${project.id}`});
  }
  return reply.code(201).send(message);
});
app.post('/v1/projects/:id/uploads',{preHandler:authenticate},async(req,reply)=>{
  const project=(await pool.query(`select id,client_id,name from projects where id=$1 and client_id=$2
    and archived_at is null and status not in ('archive','archived')`,[req.params.id,req.auth.clientId])).rows[0];if(!project)return reply.code(404).send({error:'Project not found'});
  const part=await req.file();if(!part)return reply.code(400).send({error:'Choose a file to upload'});
  const body=String(req.query?.body||'').trim(),replyToId=req.query?.replyToId||null;
  if(replyToId&&!(await pool.query('select 1 from project_messages where id=$1 and project_id=$2',[replyToId,project.id])).rowCount)return reply.code(400).send({error:'Reply target is not in this project'});
  const role=req.auth.role==='admin'?'admin':'client';
  const message=(await pool.query(`insert into project_messages(project_id,client_id,author_id,author_role,body,reply_to_id)
    values($1,$2,$3,$4,$5,$6) returning *`,[project.id,project.client_id,req.auth.sub,role,(body||`Uploaded ${cleanName(part.filename)}`).slice(0,5000),replyToId])).rows[0];
  const file=await storeProjectFile(project,req.auth.sub,role,part,message.id);await pool.query('update projects set updated_at=now() where id=$1',[project.id]);
  if(role==='client')await pool.query(`insert into notifications(client_id,type,title,entity_type,entity_id) values($1,'client-project-file',$2,'project',$3)`,[project.client_id,`Client uploaded ${file.original_name} in ${project.name}`,project.id]);
  return reply.code(201).send({message,file});
});

app.get('/v1/project-files/:id/download',{preHandler:authenticate},async(req,reply)=>{
  const row=(await pool.query('select * from project_files where id=$1',[req.params.id])).rows[0];
  if(!row||(req.auth.role!=='admin'&&row.client_id!==req.auth.clientId))return reply.code(404).send({error:'File not found'});
  return reply.type(row.mime_type||'application/octet-stream').header('content-disposition',`attachment; filename*=UTF-8''${encodeURIComponent(row.original_name)}`).send(createReadStream(join(uploadDir,row.storage_name)));
});

// ---- Vendor information: the signed form every hub client fills in (src/vendor.js, src/vault.js) ----
// The numbers are encrypted; a client never gets them back, staff open them one submission at a time and every opening is logged.
const VENDOR_SELECT=`select vs.*,c.name client_name,ru.name reviewer_name,rf.original_name tax_form_name from vendor_submissions vs join clients c on c.id=vs.client_id
  left join users ru on ru.id=vs.reviewed_by left join room_files rf on rf.id=vs.tax_form_file_id`;
const taxFormFor=async clientId=>(await pool.query(`select id,original_name name,created_at at from room_files where client_id=$1 and purpose='tax-form' and uploader_role='client' order by created_at desc limit 1`,[clientId])).rows[0]||null;
app.get('/v1/vendor',{preHandler:authenticate},async(req)=>{
  const rows=(await pool.query(`${VENDOR_SELECT} where vs.client_id=$1 order by vs.version desc`,[req.auth.clientId])).rows;
  const current=rows.find(r=>r.status!=='superseded')||null,approved=rows.find(r=>r.status==='approved')||null;
  let prefill=null;if(rows[0]&&vaultReady()){try{const d=unseal(rows[0].data_enc);prefill=Object.fromEntries(VENDOR_PUBLIC.map(k=>[k,d[k]||'']))}catch{}}
  return {ready:vaultReady(),current:vendorClientView(current),approved:Boolean(approved),activeVersion:approved?.version||null,prefill,taxForm:await taxFormFor(req.auth.clientId)};
});
app.post('/v1/vendor',{preHandler:authenticate},async(req,reply)=>{
  if(req.auth.role==='admin')return reply.code(403).send({error:'Vendor information is filled in by the client'});
  if(!vaultReady())return reply.code(503).send({error:'Secure storage for bank details is not switched on yet. Please try again shortly, or message us.'});
  const {errors,clean}=validateVendor(req.body);const tax=await taxFormFor(req.auth.clientId);
  if(!tax)errors.taxForm='Upload your W-9 (US companies) or W-8 (international) first';
  if(Object.keys(errors).length)return reply.code(400).send({error:Object.values(errors)[0],errors});
  if(!throttle(`vendor:${req.auth.clientId}`,{limit:10,windowMs:3600_000}))return reply.code(429).send({error:'Too many submissions: try again in a while'});
  const fp=fingerprint(bankParts(clean)),db=await pool.connect();let row;
  try{
    await db.query('begin');await db.query('select pg_advisory_xact_lock(hashtext($1))',['vendor:'+req.auth.clientId]);
    const approved=(await db.query(`select bank_fp from vendor_submissions where client_id=$1 and status='approved' order by version desc limit 1`,[req.auth.clientId])).rows[0];
    const version=Number((await db.query('select coalesce(max(version),0)+1 v from vendor_submissions where client_id=$1',[req.auth.clientId])).rows[0].v);
    await db.query(`update vendor_submissions set status='superseded' where client_id=$1 and status='pending'`,[req.auth.clientId]);
    const {agree,...stored}=clean;void agree;
    row=(await db.query(`insert into vendor_submissions(client_id,version,company_name,contact_name,contact_email,method,currency,bank_mask,bank_fp,tax_last4,bank_changed,tax_form_file_id,data_enc,signed_name,signed_title,signed_ip,submitted_by)
      values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) returning *`,[req.auth.clientId,version,clean.companyName,clean.contactName,clean.contactEmail,clean.method,clean.currency,maskedBank(clean),fp,last4(clean.taxId.replace(/[\s-]/g,'')),
      Boolean(approved&&approved.bank_fp!==fp),tax.id,seal(stored),clean.signedName,clean.signedTitle,req.ip||null,req.auth.sub])).rows[0];
    await db.query('commit');
  }catch(e){await db.query('rollback').catch(()=>{});throw e}finally{db.release()}
  const c=(await pool.query('select name from clients where id=$1',[req.auth.clientId])).rows[0];
  // the notice names no number: it says a form is waiting, and whether the bank details moved
  await pool.query(`insert into notifications(client_id,type,title,entity_type,entity_id) values($1,'vendor-info',$2,'vendor',$3)`,[req.auth.clientId,`${c?.name||'A client'} submitted vendor information (v${row.version})${row.bank_changed?': bank details CHANGED, verify by phone before approving':''}`,row.id]);
  return reply.code(201).send({current:vendorClientView(row)});
});
app.get('/v1/admin/clients/:id/vendor',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  if(!UUID_RE.test(String(req.params.id)))return reply.code(404).send({error:'Client not found'});
  const rows=(await pool.query(`${VENDOR_SELECT} where vs.client_id=$1 order by vs.version desc`,[req.params.id])).rows;
  return {ready:vaultReady(),submissions:rows.map(vendorAdminView),taxForm:await taxFormFor(req.params.id)};
});
async function vendorSubmission(req,reply){
  if(!UUID_RE.test(String(req.params.sid))){reply.code(404).send({error:'Not found'});return null}
  const row=(await pool.query(`${VENDOR_SELECT} where vs.id=$1`,[req.params.sid])).rows[0];if(!row){reply.code(404).send({error:'Not found'});return null}
  return row;
}
const vendorLog=(row,userId,action)=>pool.query('insert into vendor_access_log(submission_id,user_id,action) values($1,$2,$3)',[row.id,userId,action]);
// Full bank details are last-four-only for everyone, with one narrow exception: a named finance user (VENDOR_REVEAL_EMAILS) who asks for a one-time code
// sent to their own email, enters it, and sees the details for a moment. Each code opens one submission once; each opening is logged and flagged to staff.
async function vendorRevealUser(req,reply){
  const u=(await pool.query('select email,name from users where id=$1',[req.auth.sub])).rows[0];
  if(!u||!revealAllowed(u.email)){reply.code(403).send({error:'Full bank details can only be opened by the finance users named for it (VENDOR_REVEAL_EMAILS). Everyone else sees the last four digits.'});return null}
  return u;
}
app.post('/v1/admin/vendor/:sid/reveal-code',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const row=await vendorSubmission(req,reply);if(!row)return;const u=await vendorRevealUser(req,reply);if(!u)return;
  if(!throttle(`vreveal:${req.auth.sub}`,{limit:5,windowMs:15*60*1000}))return reply.code(429).send({error:'Too many codes: try again in a while'});
  const code=String(randomInt(100000,1000000));
  await pool.query(`insert into login_codes(email,code_hash,expires_at) values($1,$2,now()+interval '5 minutes')`,[`vendor-reveal:${req.auth.sub}:${row.id}`,hash(code)]);
  const sent=await sendHubEmail({to:u.email,subject:'Your code to open vendor bank details',html:hubEmailShell('Open vendor bank details',`<p>Your one-time code is <strong style="font-size:20px;letter-spacing:.15em">${code}</strong>. It opens one vendor's details once and expires in 5 minutes. If you did not ask for it, ignore this email and tell the team.</p>`)}).catch(()=>false);
  if(!sent)return reply.code(502).send({error:'The code could not be emailed. Try again in a moment.'});
  return reply.code(202).send({sentTo:u.email.replace(/^(.).*(@.*)$/,'$1••••$2')});
});
app.post('/v1/admin/vendor/:sid/reveal',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const row=await vendorSubmission(req,reply);if(!row)return;const u=await vendorRevealUser(req,reply);if(!u)return;
  // like sign-in: only wrong codes count, and once too many have been tried nothing is checked (a right code included) until the window passes
  const gk=`vguess:${req.auth.sub}`,lock=throttles.get(gk);
  if(lock&&lock.count>CODE_GUESS.limit&&Date.now()-lock.startedAt<=CODE_GUESS.windowMs&&process.env.DEV_BYPASS_AUTH!=='true')return reply.code(429).send({error:'Too many wrong codes: wait a while and ask for a new one'});
  const code=cleanCode(typeof req.body?.code==='string'||typeof req.body?.code==='number'?req.body.code:'');
  const used=code?(await pool.query(`update login_codes set consumed_at=now() where id=(select id from login_codes where email=$1 and code_hash=$2 and consumed_at is null and expires_at>now() order by created_at desc limit 1) returning id`,[`vendor-reveal:${req.auth.sub}:${row.id}`,hash(code)])).rows[0]:null;
  if(!used){
    if(!throttle(gk,CODE_GUESS)){await pool.query(`update login_codes set consumed_at=now() where email like $1 and consumed_at is null`,[`vendor-reveal:${req.auth.sub}:%`]).catch(()=>{});return reply.code(429).send({error:'Too many wrong codes: wait a while and ask for a new one'})}
    return reply.code(403).send({error:'That code is wrong or has expired. Ask for a new one.'});
  }
  throttles.delete(gk);
  let data;try{data=unseal(row.data_enc)}catch{return reply.code(503).send({error:'The stored details cannot be opened: is VENDOR_DATA_KEY the same key they were saved with?'})}
  await vendorLog(row,req.auth.sub,'reveal');
  await pool.query(`insert into notifications(client_id,type,title,entity_type,entity_id) values($1,'vendor-reveal',$2,'vendor',$3)`,[row.client_id,`${u.name||u.email} opened the full bank details of ${row.client_name} (v${row.version})`,row.id]);
  return reply.header('cache-control','no-store').send({data});
});
app.post('/v1/admin/vendor/:sid/review',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const row=await vendorSubmission(req,reply);if(!row)return;
  const decision=req.body?.decision,note=String(req.body?.note||'').trim().slice(0,1000),verified=req.body?.verifiedCall===true;
  if(row.status!=='pending')return reply.code(409).send({error:`This version is already ${row.status}`});
  if(!['approve','reject'].includes(decision))return reply.code(400).send({error:'Approve or reject it'});
  if(decision==='reject'&&note.length<3)return reply.code(400).send({error:'Tell them what to fix'});
  if(decision==='approve'&&row.bank_changed&&!verified)return reply.code(400).send({error:'The bank details changed. Call the vendor on a number you already hold, then tick "verified by phone" to approve'});
  const db=await pool.connect();
  try{
    await db.query('begin');
    if(decision==='approve')await db.query(`update vendor_submissions set status='superseded' where client_id=$1 and status='approved'`,[row.client_id]);
    await db.query(`update vendor_submissions set status=$2,reviewed_by=$3,reviewed_at=now(),review_note=$4,verified_call=$5 where id=$1`,[row.id,decision==='approve'?'approved':'rejected',req.auth.sub,note||null,verified]);
    await db.query('commit');
  }catch(e){await db.query('rollback').catch(()=>{});throw e}finally{db.release()}
  await vendorLog(row,req.auth.sub,decision);
  return vendorAdminView((await pool.query(`${VENDOR_SELECT} where vs.id=$1`,[row.id])).rows[0]);
});
app.get('/v1/admin/vendor/:sid/pdf',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const row=await vendorSubmission(req,reply);if(!row)return;
  let data;try{data=unseal(row.data_enc)}catch{return reply.code(503).send({error:'The stored details cannot be opened: is VENDOR_DATA_KEY the same key they were saved with?'})}
  const buf=await vendorPdf({sub:row,data,full:false}); // the form on file never carries the whole numbers

  return reply.type('application/pdf').header('cache-control','no-store').header('content-disposition',`attachment; filename="vendor-information-${row.company_name.replace(/[^a-z0-9]+/gi,'-').slice(0,40)}-v${row.version}.pdf"`).send(buf);
});

// ---- All files: what is sent in a room outside a product (src/room-files.js says who sees what) ----
async function storeRoomFile(clientId,userId,role,part,{projectId=null,productId=null,note=null,clientVisible=false,factoryVisible=false,purpose=null}={}){
  const originalName=cleanName(part.filename);if(!allowedExtensions.has(extname(originalName).toLowerCase()))throw Object.assign(new Error(ALLOWED_WORDS),{statusCode:415});
  const storageName=`${randomBytes(18).toString('hex')}-${originalName}`,path=join(uploadDir,storageName);
  try{
    await pipeline(part.file,createWriteStream(path,{flags:'wx'}));
    if(part.file.truncated)throw Object.assign(new Error('That file is too large'),{statusCode:413});
    return (await pool.query(`insert into room_files(client_id,project_id,product_id,uploader_id,uploader_role,original_name,storage_name,mime_type,size_bytes,note,client_visible,factory_visible,purpose)
      values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) returning *`,[clientId,projectId,productId,userId,role,originalName,storageName,mimeOf(originalName,part.mimetype),part.file.bytesRead,note,clientVisible,factoryVisible,purpose])).rows[0];
  }catch(error){await unlink(path).catch(()=>{});throw error}
}
// A file the service made itself (a stitch file, a sew-out picture) put into a room's All files, for the client to see: not through the
// upload check, since staff send it and its kind (.dst, .exp) is the point. The same file already in that room is not put there twice.
async function addRoomFileFromBuffer({clientId,userId=null,name,mime,data,note=null,projectId=null,clientVisible=true}){
  const originalName=cleanName(name);
  if((await pool.query(`select 1 from room_files where client_id=$1 and project_id is not distinct from $2 and original_name=$3 and size_bytes=$4`,[clientId,projectId,originalName,data.length])).rowCount)return {skipped:true,name:originalName};
  const storageName=`${randomBytes(18).toString('hex')}-${originalName}`,path=join(uploadDir,storageName);
  await writeFile(path,data,{flag:'wx'});
  try{
    return (await pool.query(`insert into room_files(client_id,project_id,uploader_id,uploader_role,original_name,storage_name,mime_type,size_bytes,note,client_visible,factory_visible)
      values($1,$2,$3,'admin',$4,$5,$6,$7,$8,$9,false) returning id,original_name`,[clientId,projectId,userId,originalName,storageName,mime||mimeOf(originalName),data.length,note,clientVisible])).rows[0];
  }catch(error){await unlink(path).catch(()=>{});throw error}
}
// A file belongs to a project and/or a product of this room. A product brings its project with it. null when either is not this client's.
async function roomTargets(clientId,projectId,productId){
  let project=projectId||null,product=productId||null;
  if((project&&!UUID_RE.test(String(project)))||(product&&!UUID_RE.test(String(product))))return null;
  if(product){const p=(await pool.query('select id,project_id from products where id=$1 and client_id=$2',[product,clientId])).rows[0];if(!p)return null;if(!project)project=p.project_id;else if(p.project_id&&p.project_id!==project)return null}
  if(project&&!(await pool.query('select 1 from projects where id=$1 and client_id=$2',[project,clientId])).rowCount)return null;
  return {projectId:project,productId:product};
}
const roomFileView=f=>({...f,url:f.source==='room'?`/v1/room-files/${encodeURIComponent(f.id)}/download`:`/v1/project-files/${f.id.slice(3)}/download`});
const roomProjectsFor=async clientId=>(await pool.query(`select id,name from projects where client_id=$1 and archived_at is null and status not in ('archive','archived') order by name`,[clientId])).rows;
app.get('/v1/room-files',{preHandler:authenticate},async(req)=>({files:(await listRoomFiles(pool,req.auth.clientId)).map(roomFileView),projects:await roomProjectsFor(req.auth.clientId)}));
app.post('/v1/room-files',{preHandler:authenticate},async(req,reply)=>{
  if(req.auth.role==='admin')return reply.code(403).send({error:'Staff add files from the work console'});
  const part=await req.file();if(!part)return reply.code(400).send({error:'Choose a file to send'});
  const t=await roomTargets(req.auth.clientId,req.query?.projectId,req.query?.productId);if(!t){part.file.resume();return reply.code(400).send({error:'That project or product is not in your room'})}
  const file=await storeRoomFile(req.auth.clientId,req.auth.sub,'client',part,{...t,note:String(req.query?.note||'').trim().slice(0,500)||null,purpose:req.query?.purpose==='tax-form'?'tax-form':null});
  const c=(await pool.query('select name from clients where id=$1',[req.auth.clientId])).rows[0];
  await pool.query(`insert into notifications(client_id,type,title,entity_type,entity_id) values($1,'client-room-file',$2,'room-file',$3)`,[req.auth.clientId,`${c?.name||'A client'} sent ${file.original_name}`,file.id]);
  return reply.code(201).send({file:roomFileView((await listRoomFiles(pool,req.auth.clientId)).find(f=>f.id===`rf:${file.id}`))});
});
app.delete('/v1/room-files/:fid',{preHandler:authenticate},async(req,reply)=>{
  if(req.auth.role==='admin')return reply.code(403).send({error:'Not allowed'});
  const f=await fileFor(pool,decodeURIComponent(req.params.fid),{clientId:req.auth.clientId});
  if(!f||f.source!=='rf'||f.row.uploader_role!=='client')return reply.code(404).send({error:'File not found'});
  await pool.query('delete from room_files where id=$1',[f.id]);await unlink(join(uploadDir,f.row.storage_name)).catch(()=>{});
  return {deleted:true};
});
app.get('/v1/room-files/:fid/download',{preHandler:authenticate},async(req,reply)=>{
  const f=await fileFor(pool,decodeURIComponent(req.params.fid),req.auth.role==='admin'?{admin:true}:{clientId:req.auth.clientId});
  if(!f)return reply.code(404).send({error:'File not found'});
  return reply.type(f.row.mime_type||'application/octet-stream').header('content-disposition',`attachment; filename*=UTF-8''${encodeURIComponent(f.row.original_name)}`).send(createReadStream(join(uploadDir,f.row.storage_name)));
});
app.get('/v1/admin/clients/:id/room-files',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  if(!UUID_RE.test(String(req.params.id)))return reply.code(404).send({error:'Client not found'});
  const c=(await pool.query('select id,name from clients where id=$1',[req.params.id])).rows[0];if(!c)return reply.code(404).send({error:'Client not found'});
  const products=(await pool.query('select id,title,project_id from products where client_id=$1 order by title',[c.id])).rows;
  return {client:c,files:(await listRoomFiles(pool,c.id,{admin:true})).map(roomFileView),projects:await roomProjectsFor(c.id),products};
});
app.post('/v1/admin/clients/:id/room-files',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  if(!UUID_RE.test(String(req.params.id)))return reply.code(404).send({error:'Client not found'});
  const c=(await pool.query('select id from clients where id=$1',[req.params.id])).rows[0];if(!c)return reply.code(404).send({error:'Client not found'});
  const part=await req.file();if(!part)return reply.code(400).send({error:'Choose a file to add'});
  const t=await roomTargets(c.id,req.query?.projectId,req.query?.productId);if(!t){part.file.resume();return reply.code(400).send({error:'That project or product is not in this room'})}
  const on=v=>v==='1'||v==='true',factoryVisible=on(req.query?.factoryVisible);
  if(factoryVisible&&!t.projectId){part.file.resume();return reply.code(400).send({error:'Choose a project first: a factory only sees files in the project it is assigned to'})}
  const file=await storeRoomFile(c.id,req.auth.sub,'admin',part,{...t,note:String(req.query?.note||'').trim().slice(0,500)||null,clientVisible:on(req.query?.clientVisible),factoryVisible});
  return reply.code(201).send({file:roomFileView((await listRoomFiles(pool,c.id,{admin:true})).find(f=>f.id===`rf:${file.id}`))});
});
// Staff decide who sees a file: the client (room files only: chat attachments are already in the thread), a factory (needs a project), and where it is filed.
app.patch('/v1/admin/room-files/:fid',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const f=await fileFor(pool,decodeURIComponent(req.params.fid),{admin:true});if(!f)return reply.code(404).send({error:'File not found'});
  const b=req.body||{},row=f.row,room=f.source==='rf';
  let projectId=row.project_id,productId=room?row.product_id:null;
  if(room&&('projectId' in b||'productId' in b)){
    const t=await roomTargets(row.client_id,'projectId' in b?b.projectId:null,'productId' in b?b.productId:null);if(!t)return reply.code(400).send({error:'That project or product is not in this room'});
    projectId=t.projectId;productId=t.productId;
  }
  const factoryVisible='factoryVisible' in b?Boolean(b.factoryVisible):row.factory_visible;
  if(factoryVisible&&!projectId)return reply.code(400).send({error:'Choose a project first: a factory only sees files in the project it is assigned to'});
  if(room){
    await pool.query(`update room_files set project_id=$2,product_id=$3,client_visible=$4,factory_visible=$5,note=$6 where id=$1`,
      [f.id,projectId,productId,'clientVisible' in b?Boolean(b.clientVisible):row.client_visible,factoryVisible&&Boolean(projectId),'note' in b?(String(b.note||'').trim().slice(0,500)||null):row.note]);
  }else await pool.query('update project_files set factory_visible=$2 where id=$1',[f.id,factoryVisible]);
  const list=await listRoomFiles(pool,row.client_id,{admin:true});
  return {file:roomFileView(list.find(x=>x.id===`${f.source}:${f.id}`))};
});
// Where a file can be shared: every room that is not archived, with its open projects (staff only)
app.get('/v1/admin/share-targets',{preHandler:[authenticate,adminOnly]},async()=>{
  const rows=(await pool.query(`select c.id client_id,c.name client_name,pr.id project_id,pr.name project_name from clients c left join projects pr on pr.client_id=c.id and pr.archived_at is null and coalesce(pr.status,'') not in ('archive','archived')
    where c.archived_at is null and coalesce(c.status,'') not in ('archive','archived') order by lower(c.name),lower(pr.name)`)).rows;
  const rooms=new Map();for(const r of rows){if(!rooms.has(r.client_id))rooms.set(r.client_id,{id:r.client_id,name:r.client_name,projects:[]});if(r.project_id)rooms.get(r.client_id).projects.push({id:r.project_id,name:r.project_name})}
  return {rooms:[...rooms.values()]};
});
// Share a file into other projects and rooms: each target gets its own copy (so deleting one never takes another), filed under the project
// chosen. In another room it starts hidden from that client unless clientVisible is sent: one room's files never show in another by surprise.
//   body: { targets: [{ clientId, projectId|null }], clientVisible?: boolean }   or   { everyProject: true } for every open project in the file's own room
app.post('/v1/admin/room-files/:fid/share',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const f=await fileFor(pool,decodeURIComponent(req.params.fid),{admin:true});if(!f)return reply.code(404).send({error:'File not found'});
  const row=f.row,b=req.body||{};let targets=Array.isArray(b.targets)?b.targets.slice(0,200):[];
  if(b.everyProject===true)targets=(await pool.query(`select id project_id from projects where client_id=$1 and archived_at is null and coalesce(status,'') not in ('archive','archived')`,[row.client_id])).rows.map(r=>({clientId:row.client_id,projectId:r.project_id}));
  if(!targets.length)return reply.code(400).send({error:'Choose where to share it'});
  const done=[],skipped=[];
  for(const t of targets){
    const cid=String(t?.clientId||''),pid=t?.projectId?String(t.projectId):null;
    if(!UUID_RE.test(cid)||(pid&&!UUID_RE.test(pid))){skipped.push({...t,why:'not found'});continue}
    const room=(await pool.query(`select id,name from clients where id=$1 and archived_at is null`,[cid])).rows[0];if(!room){skipped.push({...t,why:'room not found'});continue}
    if(pid&&!(await pool.query('select 1 from projects where id=$1 and client_id=$2 and archived_at is null',[pid,cid])).rowCount){skipped.push({...t,why:'project not in that room'});continue}
    if(cid===row.client_id&&(pid||null)===(row.project_id||null)){skipped.push({...t,why:'already there'});continue}
    // the same file already shared to that place: not copied twice
    if((await pool.query(`select 1 from room_files where client_id=$1 and project_id is not distinct from $2 and original_name=$3 and size_bytes=$4`,[cid,pid,row.original_name,row.size_bytes])).rowCount){skipped.push({...t,why:'already there'});continue}
    const storageName=`${randomBytes(18).toString('hex')}-${row.original_name}`;
    try{await copyFile(join(uploadDir,row.storage_name),join(uploadDir,storageName))}catch{return reply.code(410).send({error:'The file is missing from storage, so it cannot be shared'})}
    const sameRoom=cid===row.client_id,visible=sameRoom?(f.source==='rf'?Boolean(row.client_visible)||row.uploader_role==='client':true):b.clientVisible===true;
    await pool.query(`insert into room_files(client_id,project_id,uploader_id,uploader_role,original_name,storage_name,mime_type,size_bytes,note,client_visible,factory_visible)
      values($1,$2,$3,'admin',$4,$5,$6,$7,$8,$9,false)`,[cid,pid,UUID_RE.test(String(req.auth.sub||''))?req.auth.sub:null,row.original_name,storageName,row.mime_type,row.size_bytes,(row.note||'').slice(0,400)||null,visible]);
    done.push({clientId:cid,projectId:pid,room:room.name});
  }
  return {shared:done.length,done,skipped};
});
// Staff erase a file from a room: one sent from the Files panel or added by staff, or an attachment in a project chat (its message stays,
// without the attachment). The stored file goes too; copies shared into other projects or rooms are their own files and stay.
app.delete('/v1/admin/room-files/:fid',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const f=await fileFor(pool,decodeURIComponent(req.params.fid),{admin:true});if(!f)return reply.code(404).send({error:'File not found'});
  await pool.query(`delete from ${f.source==='rf'?'room_files':'project_files'} where id=$1`,[f.id]);await unlink(join(uploadDir,f.row.storage_name)).catch(()=>{});
  return {deleted:true};
});

app.get('/v1/products/:id', { preHandler: authenticate }, async (req, reply) => {
  const product=withRendering((await pool.query(`select p.*,${HAS_RENDERING_SQL} from products p where p.id=$1 and p.client_id=$2
    and not exists(select 1 from projects archived_project where archived_project.id=p.project_id
      and (archived_project.archived_at is not null or archived_project.status in ('archive','archived')))`,[req.params.id,req.auth.clientId])).rows[0]);
  if(!product)return reply.code(404).send({error:'Product not found'});
  const [brief,milestones,quotes,approvals,files,activity,productionRuns,shipments,assets,assetVersions,comments,configuration,priceTiers]=await Promise.all([
    pool.query('select * from product_briefs where product_id=$1',[product.id]),
    pool.query('select * from milestones where product_id=$1 order by sort_order',[product.id]),
    pool.query(`select id,product_id,version,currency,quantity,tooling_cents,freight_cents,status,expires_at,created_at,wholesale_cents,srp_cents,notes,
      decided_by,decided_at,decision_notes,case when decision_signature is null then null else jsonb_build_object('name',decision_signature->>'name','at',decision_signature->>'at','ink',decision_signature->>'ink') end decision_signature,
      shopify_draft_order_name,shopify_draft_order_status,shopify_invoice_url,shopify_invoice_sent_at,shopify_order_id,shopify_financial_status,shopify_fulfillment_status
      from quotes where product_id=$1 order by version desc`,[product.id]),
    pool.query(`select ap.*,av.original_name,av.version asset_version,a.name asset_name,a.kind asset_kind
      from approvals ap left join asset_versions av on av.id=ap.asset_version_id left join assets a on a.id=av.asset_id
      where ap.product_id=$1 order by ap.requested_at desc`,[product.id]),
    pool.query(`select f.* from files f join requests r on r.id=f.request_id
      where r.product_id=$1 and r.client_id=$2 order by f.created_at desc`,[product.id,req.auth.clientId]),
    pool.query('select * from activities where product_id=$1 order by created_at desc',[product.id]),
    pool.query(`select pr.id,pr.po_number,pr.quantity,pr.status,pr.sample_status,pr.ex_factory_date,pr.eta_date,pr.notes,
      (select qi.status from qc_inspections qi where qi.production_run_id=pr.id order by qi.created_at desc limit 1) qc_status
      from production_runs pr where pr.product_id=$1 order by pr.created_at desc`,[product.id]),
    pool.query(`select sh.id,sh.production_run_id,sh.carrier,sh.tracking_number,sh.tracking_url,sh.status,sh.destination,sh.shipped_at,sh.eta_date,sh.delivered_at
      from shipments sh join production_runs pr on pr.id=sh.production_run_id where pr.product_id=$1 order by sh.created_at desc`,[product.id]),
    pool.query(`select * from assets where product_id=$1 and visibility='client' order by updated_at desc`,[product.id]),
    pool.query(`select av.* from asset_versions av join assets a on a.id=av.asset_id
      where a.product_id=$1 and a.visibility='client' order by av.created_at desc`,[product.id]),
    pool.query(`select c.*,u.email author_email from comments c left join users u on u.id=c.author_id
      where c.product_id=$1 and c.visibility='client' order by c.created_at desc`,[product.id]),
    pool.query(`select product_id,blank_name,material,construction,decoration_method,decoration_locations,artwork_width_in,artwork_height_in,
      colorways,sizes,variant_plan,packaging,fulfillment,moq,sample_required,lead_time_days,notes,status,updated_at
      from product_configurations where product_id=$1`,[product.id]),
    pool.query(`select id,min_quantity,max_quantity,wholesale_cents,duties_cents,srp_cents,setup_cents,freight_cents,lead_time_days,notes
      from price_tiers where product_id=$1 order by min_quantity`,[product.id])
  ]);
  const latestQuote=quotes.rows[0]||null,quoteDecision={...quoteReadiness(product,configuration.rows[0]||null,latestQuote),quote:latestQuote,state:latestQuote?.status||null};
  return {product,brief:brief.rows[0]||null,milestones:milestones.rows,quotes:quotes.rows,quoteDecision,approvals:approvals.rows,files:files.rows,
    activity:activity.rows,productionRuns:productionRuns.rows,shipments:shipments.rows,assets:assets.rows,
    assetVersions:assetVersions.rows,comments:comments.rows,configuration:configuration.rows[0]||null,priceTiers:priceTiers.rows};
});

app.post('/v1/quotes/:id/decision', { preHandler: authenticate }, async (req, reply) => {
  const decision=String(req.body?.decision||'');
  if(!['approved','declined'].includes(decision))return reply.code(400).send({error:'decision must be approved or declined'});
  const client=await pool.connect();
  try{
    await client.query('begin');
    const row=(await client.query(`select q.*,p.title product_title,p.product_type,p.project_id,p.client_id,pr.name project_name,c.name client_name,
      (select to_jsonb(pc) from product_configurations pc where pc.product_id=p.id) configuration
      from quotes q join products p on p.id=q.product_id join clients c on c.id=p.client_id left join projects pr on pr.id=p.project_id
      where q.id=$1 and p.client_id=$2 for update of q`,[req.params.id,req.auth.clientId])).rows[0];
    if(!row)throw Object.assign(new Error('Quote not found'),{statusCode:404});
    const latest=(await client.query('select id from quotes where product_id=$1 order by version desc limit 1',[row.product_id])).rows[0];
    if(latest?.id!==row.id)throw Object.assign(new Error('A newer quote is available for review'),{statusCode:409});
    const readiness=quoteReadiness({title:row.product_title,product_type:row.product_type},row.configuration,row);
    if(!readiness.ready)throw Object.assign(new Error(`Quote is not ready for approval: ${readiness.missing.join(', ')}`),{statusCode:409});
    const status=decision==='approved'?'accepted':'declined',notes=String(req.body?.notes||'').trim().slice(0,2000)||null;
    // approving is signing: the name, and the signature drawn with a finger in the hub, kept in ink (src/signatures.js)
    let signature=null;
    if(decision==='approved'){const who=(await client.query(`select coalesce(nullif(name,''),email) n from users where id=$1`,[req.auth.sub])).rows[0]?.n||'',sg=cleanAcceptSignature(req.body,who);let ink=null;
      if(sg.image!=null){const m=await signatures.inkFromDrawing(sg.image,req.auth.sub);if(m.error)throw Object.assign(new Error(m.error),{statusCode:422});ink=m.id}
      signature={name:sg.name||who,at:new Date().toISOString(),ip:req.ip||'',ua:String(req.headers['user-agent']||'').slice(0,300),...(ink?{ink}:{})}}
    const updated=(await client.query(`update quotes set status=$1,decided_by=$2,decided_at=now(),decision_notes=$3,decision_signature=$5::jsonb where id=$4 and status='issued' returning *`,
      [status,req.auth.sub,notes,row.id,signature?JSON.stringify(signature):null])).rows[0];
    if(!updated)throw Object.assign(new Error('This quote has already been decided'),{statusCode:409});
    if(decision==='approved')await client.query(`update products set status='in-development',risk_level='on-track',updated_at=now() where id=$1`,[row.product_id]);
    else await client.query(`update products set risk_level='attention',updated_at=now() where id=$1`,[row.product_id]);
    await applyFlow(client,row.product_id,decision==='approved'?'quote-accepted':'quote-declined',{actorId:req.auth.sub,note:`quote v${row.version}`});
    const action=decision==='approved'?'approved':'declined',next=decision==='approved'?' The product is ready to move into development.':'';
    const message=`${row.client_name} ${action} quote v${row.version} for ${row.product_title}.${next}${notes?` Note: ${notes}`:''}`;
    if(row.project_id)await client.query(`insert into project_messages(project_id,client_id,author_id,author_role,body) values($1,$2,$3,'client',$4)`,[row.project_id,row.client_id,req.auth.sub,message]);
    await client.query('insert into activities(client_id,product_id,actor_id,type,summary) values($1,$2,$3,$4,$5)',[row.client_id,row.product_id,req.auth.sub,'quote-decision',message]);
    await client.query(`insert into notifications(client_id,type,title,entity_type,entity_id) values($1,'quote-decision',$2,'quote',$3)`,[row.client_id,message,row.id]);
    await client.query('commit');
    await syncProductQuoteDeal(pool,row.id,{actorId:req.auth.sub,log:app.log}); // accepting wins the product's deal, declining loses it
    let deposit=null;
    if(decision==='approved')deposit=await createDepositInvoice(row.id,req.auth.sub).catch(e=>{app.log.error({err:e.message,quoteId:row.id},'sample deposit not invoiced');return null});
    await notifyStaff(`${row.client_name} ${decision==='approved'?'accepted':'declined'} quote v${row.version} — ${row.product_title}`,`<p>${emailEscape(message)}</p>${hubButton(`${workHubUrl}/clients/${row.client_id}`,'Open the client room')}`);
    return {...updated,decision,nextStage:decision==='approved'?'development':null,deposit:deposit?{id:deposit.id,number:deposit.number,amountCents:deposit.amount_cents,payUrl:deposit.external_url}:null};
  }catch(error){await client.query('rollback').catch(()=>{});throw error}finally{client.release()}
});

app.post('/v1/approvals/:id/decision', { preHandler: authenticate }, async (req, reply) => {
  const decision=String(req.body?.decision||'');
  if(!['approved','changes-requested'].includes(decision))return reply.code(400).send({error:'decision must be approved or changes-requested'});
  const row=(await pool.query(`update approvals a set status=$1,notes=coalesce($2,a.notes),decided_by=$3,decided_at=now()
    from products p where a.id=$4 and a.product_id=p.id and p.client_id=$5 and a.status='pending'
    returning a.*,p.title product_title,p.client_id`,
    [decision,req.body?.notes||null,req.auth.sub,req.params.id,req.auth.clientId])).rows[0];
  if(!row)return reply.code(404).send({error:'Pending approval not found'});
  let versionLabel='';
  if(row.asset_version_id){const linked=(await pool.query(`select av.version,a.id asset_id,a.name from asset_versions av join assets a on a.id=av.asset_id where av.id=$1`,[row.asset_version_id])).rows[0];
    if(linked){versionLabel=` ${linked.name} v${linked.version}`;await pool.query(`update assets set status=$1,approved_version_id=case when $1='approved' then $2 else approved_version_id end,updated_at=now() where id=$3`,[decision==='approved'?'approved':'working',row.asset_version_id,linked.asset_id]);}}
  // a sample approval moves the product (to production, or back to the spec); artwork and other approvals only record the decision
  if(row.kind==='sample')await flow(row.product_id,decision==='approved'?'sample-approved':'sample-changes',{actorId:req.auth.sub,note:row.notes||null});
  await pool.query(`update products set risk_level=$2,updated_at=now() where id=$1`,[row.product_id,decision==='approved'?'on-track':'attention']);
  await pool.query('insert into activities(client_id,product_id,actor_id,type,summary) values($1,$2,$3,$4,$5)',
    [req.auth.clientId,row.product_id,req.auth.sub,'approval',decision==='approved'?`Approved${versionLabel||' '+row.title}`:`Requested changes to${versionLabel||' '+row.title}`]);
  await pool.query('insert into notifications(client_id,type,title,entity_type,entity_id) values($1,$2,$3,$4,$5)',[req.auth.clientId,'approval-decision',`${decision==='approved'?'Approved':'Changes requested'}: ${versionLabel.trim()||row.title}`,'approval',row.id]);
  return row;
});

app.post('/v1/requests', { preHandler: authenticate }, async (req, reply) => {
  const { type, title, details, dueDate, productId } = req.body || {};
  if (!type || !title || !details) return reply.code(400).send({ error: 'type, title, and details are required' });
  // a request does not have to be about a product: a new client has none yet, and a question or some artwork may not belong to one
  let pid = null;
  if (productId) {
    if (!UUID_RE.test(String(productId)) || !(await pool.query('select 1 from products where id=$1 and client_id=$2', [productId, req.auth.clientId])).rowCount) return reply.code(400).send({ error: 'Select a valid product' });
    pid = productId;
  }
  const row = (await pool.query(
    `insert into requests(client_id,user_id,type,title,details,due_date,product_id) values($1,$2,$3,$4,$5,$6,$7) returning *`,
    [req.auth.clientId, req.auth.sub, type, title, details, dueDate || null, pid]
  )).rows[0];
  if (!req.auth.preview) {
    const who = (await pool.query(`select c.name client_name, coalesce(nullif(u.name,''), u.email) author from clients c left join users u on u.id=$2 where c.id=$1`, [req.auth.clientId, req.auth.sub])).rows[0] || {};
    notifyRoomStaff(req.auth.clientId, { subject: `New request from ${who.client_name || 'a client'}: ${String(title).slice(0, 120)}`, type: 'client-request', title: `New request: ${String(title).slice(0, 200)}`, entityType: 'request', entityId: row.id,
      body: `<p><strong>${emailEscape(who.author || 'Someone')}</strong> at <strong>${emailEscape(who.client_name || '')}</strong> sent a request${dueDate ? ` (wanted by ${emailEscape(dueDate)})` : ''}:</p><p><strong>${emailEscape(title)}</strong></p><p style="white-space:pre-wrap">${emailEscape(String(details).slice(0, 4000))}</p>`,
      link: `${workHubUrl}/clients/${req.auth.clientId}#requests` });
  }
  return reply.code(201).send(row);
});

// Staff move a client's request along: in progress, done or declined. An optional reply goes to the client in the project thread.
const REQUEST_STATUSES=['submitted','in-progress','done','declined'];
app.patch('/v1/admin/requests/:id',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const status=String(req.body?.status||'');if(!REQUEST_STATUSES.includes(status))return reply.code(400).send({error:`Status must be one of: ${REQUEST_STATUSES.join(', ')}`});
  const reply_=String(req.body?.reply||'').trim().slice(0,4000);
  const row=(await pool.query(`update requests set status=$1,updated_at=now() where id=$2 returning *`,[status,req.params.id])).rows[0];
  if(!row)return reply.code(404).send({error:'Request not found'});
  const product=row.product_id?(await pool.query('select id,title,project_id from products where id=$1',[row.product_id])).rows[0]:null;
  await pool.query(`insert into activities(client_id,product_id,actor_id,type,summary) values($1,$2,$3,'request',$4)`,[row.client_id,product?.id||null,req.auth.sub,`Request "${row.title}" marked ${status.replace('-',' ')}`]);
  if(reply_&&product?.project_id)await pool.query(`insert into project_messages(project_id,client_id,author_id,author_role,body) values($1,$2,$3,'admin',$4)`,[product.project_id,row.client_id,req.auth.sub,`Re: ${row.title} (${status.replace('-',' ')}) — ${reply_}`]);
  return row;
});
app.post('/v1/requests/:id/files', { preHandler: authenticate }, async (req, reply) => {
  const request = await pool.query('select id from requests where id=$1 and client_id=$2', [req.params.id, req.auth.clientId]);
  if (!request.rowCount) return reply.code(404).send({ error: 'Request not found' });
  const part = await req.file();
  if (!part) return reply.code(400).send({ error: 'One file is required' });
  const originalName = cleanName(part.filename);
  if (!allowedExtensions.has(extname(originalName).toLowerCase())) return reply.code(415).send({ error: ALLOWED_WORDS });
  const storageName = `${randomBytes(18).toString('hex')}-${originalName}`;
  const path = join(uploadDir, storageName);
  try {
    await pipeline(part.file, createWriteStream(path, { flags: 'wx' }));
    const row = (await pool.query(
      'insert into files(client_id,request_id,uploader_id,original_name,storage_name,mime_type,size_bytes) values($1,$2,$3,$4,$5,$6,$7) returning id,original_name,mime_type,size_bytes,created_at',
      [req.auth.clientId, req.params.id, req.auth.sub, originalName, storageName, part.mimetype, part.file.bytesRead]
    )).rows[0];
    return reply.code(201).send(row);
  } catch (error) { await unlink(path).catch(()=>{}); throw error; }
});

// ---- Tech packs: built in the work console, published to the client hub, shared with factories by link ----
async function loadAdminTechPack(productId){
  const product=(await pool.query(`select p.id,p.client_id,p.project_id,p.title,p.product_type,p.shopify_handle,p.description_html,p.shopify_image_url,p.shopify_image_alt,p.current_stage,
    c.name client_name,c.slug client_slug,c.contact_name client_contact_name,c.contact_email client_contact_email,pr.name project_name from products p join clients c on c.id=p.client_id left join projects pr on pr.id=p.project_id where p.id=$1`,[productId])).rows[0];
  if(!product)return null;
  const [pack,configuration,brief]=await Promise.all([
    pool.query('select * from tech_packs where product_id=$1',[productId]),
    pool.query(`select pc.*,s.name supplier_name from product_configurations pc left join suppliers s on s.id=pc.supplier_id where pc.product_id=$1`,[productId]),
    pool.query('select * from product_briefs where product_id=$1',[productId])]);
  return {product,techPack:pack.rows[0]||null,configuration:configuration.rows[0]||null,brief:brief.rows[0]||null};
}
// The version a page must hold to save over this pack: the later of the last save and the assistant landing. (The assistant
// does not touch updated_at, because an untouched draft is defined by updated_at = created_at and the nudge email relies on it.)
const packEtag=row=>{const t=Math.max(row?.updated_at?new Date(row.updated_at).getTime():0,row?.ai_completed_at?new Date(row.ai_completed_at).getTime():0);return t?new Date(t).toISOString():null};
function techPackPayload(row){
  if(!row)return null;
  const publishedData=row.published_data?normalizeTechPack(row.published_data):null,verification=normalizeVerification(row.verification,row.version);
  return {id:row.id,productId:row.product_id,version:row.version,status:row.status,initiatedBy:row.initiated_by||'brand',submittedAt:row.submitted_at||null,source:row.source||'hub',followupSentAt:row.followup_sent_at||null,aiStatus:row.ai_status||null,aiReviewedAt:row.ai_reviewed_at||null,aiError:row.ai_error||null,aiAttempts:row.ai_attempts||0,billing:row.billing||null,paidAt:row.paid_at||null,checkoutUrl:row.pay_invoice_url||null,data:normalizeTechPack(row.data),publishedAt:row.published_at,publishedData,
    verification,readiness:publishedData?techPackReadiness(publishedData,verification):null,lockedAt:row.locked_at||null,clientPack:clientPackView(row.client_pack),
    revisions:Array.isArray(row.revisions)?row.revisions:[],updatedAt:row.updated_at,createdAt:row.created_at,etag:packEtag(row),
    viewRequest:(()=>{const r=row.view_request;if(!r||!Array.isArray(r.views))return null;const still=missingViews(row.data).filter(v=>r.views.includes(v));return still.length?{views:still,at:r.at}:null})()};
}
// Applies a change to the verification chain of the CURRENT published version only; a concurrent publish makes the write a no-op.
// The tech pack PDF is filed in the product's folder when a version is published and re-made when its signatures or pictures change.
// Made a moment later and one at a time per product, so a burst of acknowledgements makes one PDF, and it never holds up the request that caused it.
const pdfTimers=new Map();
function queueTechPackPdf(productId,actorId=null){
  clearTimeout(pdfTimers.get(productId));
  pdfTimers.set(productId,setTimeout(async()=>{
    pdfTimers.delete(productId);
    try{
      const r=await refreshTechPackPdf({pool,uploadDir,productId,actorId});
      if(r&&r.isNew){
        await pool.query(`insert into notifications(client_id,type,title,entity_type,entity_id) values($1,'file',$2,'product',$3)`,[r.clientId,`New in your folder: ${r.title} tech pack v${r.version} (PDF)`,productId]).catch(()=>{});
        await pool.query(`insert into activities(client_id,product_id,actor_id,type,summary) values($1,$2,$3,'asset',$4)`,[r.clientId,productId,actorId,`Tech pack v${r.version} PDF added to the product folder`]).catch(()=>{});
      }
    }catch(err){app.log.warn({err:err.message,productId},'tech pack PDF not made')}
  },1500));
}
async function updateVerification(packId,version,mutate){
  const row=(await pool.query('select * from tech_packs where id=$1',[packId])).rows[0];
  if(!row||row.version!==version)return null;
  const verification=normalizeVerification(row.verification,row.version);
  mutate(verification);
  const locked=Boolean(verification.clientSign&&verification.brandSign&&verification.factorySign);
  const updated=(await pool.query(`update tech_packs set verification=$3,locked_at=case when $4 then coalesce(locked_at,now()) else null end where id=$1 and version=$2 returning *`,
    [packId,version,verification,locked])).rows[0]||null;
  if(updated){await pool.query(`update tech_pack_versions set verification=$3,locked_at=$4 where tech_pack_id=$1 and version=$2`,[packId,version,verification,updated.locked_at]);queueTechPackPdf(updated.product_id)}
  return updated;
}
// Moves a product along its milestones (src/flow.js). It never fails the request it rides on: a flow that cannot be written is logged.
const flow=(productId,event,opts={},q=pool)=>applyFlow(q,productId,event,opts).catch(err=>{app.log.warn({err:err.message,productId,event},'product flow not updated');return {changed:false}});
const shareRow=s=>({id:s.id,kind:s.kind||'review',includeModel:Boolean(s.include_model),supplierId:s.supplier_id||null,assigned:Boolean(s.assigned),waived:Boolean(s.waived_at),label:s.label,email:s.email,createdAt:s.created_at,expiresAt:s.expires_at,revokedAt:s.revoked_at,lastViewedAt:s.last_viewed_at,viewCount:s.view_count,
  active:!s.revoked_at&&(!s.expires_at||new Date(s.expires_at)>new Date())});
app.get('/v1/admin/products/:id/tech-pack',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const ctx=await loadAdminTechPack(req.params.id);if(!ctx)return reply.code(404).send({error:'Product not found'});
  const shares=ctx.techPack?(await pool.query('select * from tech_pack_shares where tech_pack_id=$1 order by created_at desc',[ctx.techPack.id])).rows:[];
  const seed=seedTechPack(ctx);
  return {product:ctx.product,techPack:ctx.techPack?{...techPackPayload(ctx.techPack),loop:await latestLoop(ctx.techPack.id)}:null,seed,completeness:techPackCompleteness(ctx.techPack?.data||seed),shares:shares.map(shareRow),assignment:await assignmentView(ctx),suppliers:(await pool.query(`select id,name,contact_email,country from suppliers where status='active' order by lower(name)`)).rows.map(x=>({id:x.id,name:x.name,email:x.contact_email||'',country:x.country||''})),workHubUrl,clientHubUrl,translations:packTranslations(ctx.techPack),aiEnabled:aiEnabled(),loopEnabled:LOOP_ON(),cutoutEnabled:cutoutEnabled(),lab:(await pool.query(`select c.id, c.name, c.plan_id "planId", p.name "planName", c.product_id "productId", '/tech-packs/'||c.product_id "productUrl" from lab_concepts c left join lab_plans p on p.id=c.plan_id where c.product_id=$1`,[req.params.id])).rows[0]||null};
});
// Sketches travel inline as data URLs, so this route accepts a larger body than the default 1MB.
// The card at the front of a product (hub and work console) reads product_configurations. The tech pack feeds it, so editing the pack updates the card
// the way a new price or MOQ does. A field the pack states overwrites the card; a field it leaves blank never erases anything. Only what the client
// is allowed to see is passed in: their own draft, or a version staff have published.
async function syncCardFromTechPack(productId,data,q=pool){
  const f=cardFieldsFromPack(data);if(!f)return false;
  const cur=(await q.query('select material,decoration_method,decoration_locations,colorways,sizes from product_configurations where product_id=$1',[productId])).rows[0];
  const next={material:f.material??cur?.material??null,decoration_method:f.decoration_method??cur?.decoration_method??null,decoration_locations:f.decoration_locations??cur?.decoration_locations??[],colorways:f.colorways??cur?.colorways??[],sizes:f.sizes??cur?.sizes??[]};
  if(cur&&JSON.stringify(cur)===JSON.stringify(next))return false;
  await q.query(`insert into product_configurations(product_id,material,decoration_method,decoration_locations,colorways,sizes) values($1,$2,$3,$4,$5,$6)
    on conflict(product_id) do update set material=excluded.material,decoration_method=excluded.decoration_method,decoration_locations=excluded.decoration_locations,colorways=excluded.colorways,sizes=excluded.sizes,updated_at=now()`,
    [productId,next.material,next.decoration_method,next.decoration_locations,next.colorways,next.sizes]);
  return true;
}
const syncCardQuietly=(productId,data)=>syncCardFromTechPack(productId,data).catch(err=>app.log.warn({err:err.message,productId},'product card not updated from the tech pack'));
app.put('/v1/admin/products/:id/tech-pack',{preHandler:[authenticate,adminOnly],bodyLimit:40_000_000},async(req,reply)=>{
  const ctx=await loadAdminTechPack(req.params.id);if(!ctx)return reply.code(404).send({error:'Product not found'});
  {const sent=req.body?.data;if(!sent||typeof sent!=='object'||Array.isArray(sent))return reply.code(400).send({error:'Nothing to save — reload the page and try again'})}
  // A page opened before someone else saved (a colleague, the client's team handing over a sample review, the assistant) holds an older pack:
  // saving it would wipe what landed since. The page sends the version it started from; a different one is refused and the page reloads.
  if(req.body.baseEtag&&ctx.techPack&&ctx.techPack.updated_by&&ctx.techPack.updated_by!==req.auth.sub&&packEtag(ctx.techPack)&&Math.abs(new Date(req.body.baseEtag).getTime()-new Date(packEtag(ctx.techPack)).getTime())>5)
    return reply.code(409).send({error:'Someone else saved this pack while you had it open (a colleague, a sample review handed over, or the assistant). It has been reloaded with their changes — make your last change again.',code:'STALE'});
  const data=await keepFreshViews(ctx.techPack?.id,normalizeTechPack(req.body?.data));data.clientPack=null;
  const row=(await pool.query(`insert into tech_packs(product_id,client_id,data,created_by,updated_by) values($1,$2,$3,$4,$4)
    on conflict(product_id) do update set data=excluded.data,updated_by=excluded.updated_by,updated_at=now() returning *`,[ctx.product.id,ctx.product.client_id,data,req.auth.sub])).rows[0];
  // staff finishing a client's own unpublished draft: the card follows. Anything else reaches the card when it is published.
  if(row.initiated_by==='client'&&!row.published_at)await syncCardQuietly(ctx.product.id,data);
  return {techPack:techPackPayload(row),completeness:techPackCompleteness(data)};
});
// Stored translations, keyed by language: { zh: { strings: { en: zh }, model, at } }. Only languages with content are returned.
const packTranslations=row=>{const t=row?.translations&&typeof row.translations==='object'?row.translations:{};return Object.fromEntries(Object.entries(t).filter(([k,v])=>TRANSLATION_LANGS.includes(k)&&v&&typeof v.strings==='object'&&Object.keys(v.strings).length))};
// The map is built from the draft AND the published version, so a reader of one version only gets the strings in it (no draft text leaks to a factory).
const translationsForPack=(row,data)=>{const allowed=new Set(packStrings(data));return Object.fromEntries(Object.entries(packTranslations(row)).map(([lang,v])=>{const strings=Object.fromEntries(Object.entries(v.strings).filter(([src])=>allowed.has(src)));return [lang,{...v,strings,count:Object.keys(strings).length}]}).filter(([,v])=>v.count>0))};
// Factory language. Future Basics presses the button in the work console; the factory link then renders in that language.
// Only strings not yet translated are sent to the model, so re-running after an edit is cheap.
app.post('/v1/admin/products/:id/tech-pack/translate',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const lang=String(req.body?.lang||'zh');if(!TRANSLATION_LANGS.includes(lang))return reply.code(400).send({error:'Unsupported language'});
  const ctx=await loadAdminTechPack(req.params.id);if(!ctx)return reply.code(404).send({error:'Product not found'});
  if(!ctx.techPack)return reply.code(409).send({error:'Save the tech pack before translating it'});
  if(!aiEnabled())return reply.code(503).send({error:'Translation needs the assistant — add ANTHROPIC_API_KEY to the service'});
  const row=ctx.techPack,current=[...new Set([...packStrings(row.data),...(row.published_data?packStrings(row.published_data):[])])];
  const cached=packTranslations(row)[lang]?.strings||{},missing=current.filter(s=>!cached[s]);
  let model=packTranslations(row)[lang]?.model||null;
  if(missing.length){try{const r=await translateStrings(missing,{lang});Object.assign(cached,r.map);model=r.model}catch(e){req.log.error({err:e},'translate failed');return reply.code(502).send({error:'Translation failed — '+e.message})}}
  const strings=Object.fromEntries(current.filter(s=>cached[s]).map(s=>[s,cached[s]]));
  const entry={strings,model,at:new Date().toISOString(),count:Object.keys(strings).length};
  await pool.query(`update tech_packs set translations=jsonb_set(coalesce(translations,'{}'::jsonb),$2::text[],$3::jsonb) where id=$1`,[row.id,[lang],JSON.stringify(entry)]);
  if(missing.length)await pool.query(`insert into activities(client_id,product_id,type,summary,metadata) values($1,$2,'tech-pack',$3,$4)`,[row.client_id,row.product_id,`Tech pack translated for the factory (${LANG_LABELS[lang]?.label||lang}) — ${missing.length} new phrase${missing.length===1?'':'s'}`,{techPackId:row.id,lang,model}]);
  return {lang,...entry,translated:missing.length};
});
// Learning loop: at each milestone, diff the assistant's snapshot against the pack people kept and store the result.
async function recordDraftEdits(packId,stage){
  try{
    const row=(await pool.query('select id,product_id,client_id,version,data,published_data,ai_draft from tech_packs where id=$1',[packId])).rows[0];
    if(!row||!row.ai_draft)return null;
    const current=['published','approved','countersigned'].includes(stage)&&row.published_data?row.published_data:row.data;
    const sampleSize=normalizeTechPack(current).style.sampleSize||'';
    const stats=draftDiff(row.ai_draft,current,{sampleSize});
    await pool.query(`insert into tech_pack_edit_stats(tech_pack_id,product_id,client_id,stage,version,stats) values($1,$2,$3,$4,$5,$6)
      on conflict(tech_pack_id,stage,version) do update set stats=excluded.stats,created_at=now()`,[row.id,row.product_id,row.client_id,stage,row.version||0,JSON.stringify(stats)]);
    return stats;
  }catch(e){app.log.warn({err:e.message,packId,stage},'draft edit stats not recorded');return null}
}
const STAGE_ORDER=['submitted','checked','published','approved','countersigned'];
async function learningRows(limit=300){
  // the furthest milestone each pack reached, so a pack counts once
  return (await pool.query(`select distinct on (s.tech_pack_id) s.*,p.title product_title,c.name client_name from tech_pack_edit_stats s join products p on p.id=s.product_id join clients c on c.id=s.client_id
    order by s.tech_pack_id,array_position($1::text[],s.stage) desc nulls last,s.version desc,s.created_at desc limit $2`,[STAGE_ORDER,limit])).rows;
}
app.get('/v1/admin/products/:id/tech-pack/learning',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const row=(await pool.query('select id,version,data,published_data,ai_draft,ai_draft_at,ai_model,ai_status from tech_packs where product_id=$1',[req.params.id])).rows[0];
  if(!row)return reply.code(404).send({error:'Tech pack not found'});
  const stages=(await pool.query('select stage,version,stats,created_at from tech_pack_edit_stats where tech_pack_id=$1 order by created_at',[row.id])).rows;
  if(!row.ai_draft)return {hasDraft:false,aiStatus:row.ai_status||null,stages};
  const sampleSize=normalizeTechPack(row.data).style.sampleSize||'';
  return {hasDraft:true,draftAt:row.ai_draft_at,model:row.ai_model,aiStatus:row.ai_status||null,version:row.version,current:draftDiff(row.ai_draft,row.data,{sampleSize}),
    published:row.published_data?draftDiff(row.ai_draft,row.published_data,{sampleSize}):null,stages};
});
app.get('/v1/admin/learning',{preHandler:[authenticate,adminOnly]},async()=>{
  const rows=await learningRows(500);
  return {summary:aggregateDiffs(rows),packs:rows.map(r=>({techPackId:r.tech_pack_id,productId:r.product_id,productTitle:r.product_title,clientName:r.client_name,stage:r.stage,version:r.version,keptRate:r.stats?.keptRate??null,at:r.created_at}))};
});
// What the client and the factories read is a copy of the pack taken at publish. The approved hero (the reference picture the pack is built from) lives
// beside the pack, not in it, so it is put on the copy as the first picture, with the colourway pictures that are in the pack after it.
async function withApprovedHero(packId,data){
  try{
    const h=(await pool.query(`select * from tech_pack_heroes where tech_pack_id=$1 and status='approved' order by approved_at desc nulls last limit 1`,[packId])).rows[0];
    if(!h)return data;
    const image=await heroThumb(await heroBuffer(h),900,80);
    const rest=(data.renderings||[]).filter(r=>!/^hero-/.test(String(r?.id||'')));
    return {...data,renderings:[{id:`hero-${String(h.id).replace(/-/g,"").slice(0,16)}`,name:'Reference picture',note:'The approved picture this pack is built from',image},...rest].slice(0,6)};
  }catch(e){app.log.warn({err:e.message,packId},'approved hero not added to the published copy');return data}
}
// ---- Pack pictures as links. The pictures live inside the pack, so anything that needs them as files (the Shopify export most of all: Shopify fetches media from a URL)
// gets a signed, expiring link to one picture of the PUBLISHED pack. The link is the permission: it names the product, the picture and an expiry, and is signed with the
// server's secret, so it cannot be edited into another picture or kept forever. A draft is never served this way.
const mediaSig=(pid,key,exp)=>createHmac('sha256',Buffer.from(secret)).update(`media|${pid}|${key}|${exp}`).digest('base64url').slice(0,32);
const mediaUrl=(pid,key,ttl=3600)=>{const exp=Math.floor(Date.now()/1000)+ttl;return `${clientHubUrl}/m/${pid}/${encodeURIComponent(key)}/${exp}/${mediaSig(pid,key,exp)}`};
function packMedia(data){
  const d=normalizeTechPack(data),out=[];
  d.sketches.forEach(sk=>{if(sk.image)out.push({key:`view.${sk.id}`,kind:'view',name:`${sk.view}${sk.label?' · '+sk.label:''}`,uri:sk.image});if(sk.hero?.image)out.push({key:`hero.${sk.id}`,kind:'hero',name:`${sk.view} · reference picture`,uri:sk.hero.image})});
  d.renderings.forEach(r=>{if(r.image)out.push({key:`render.${r.id}`,kind:'rendering',name:r.name||'Rendering',uri:r.image})});
  d.artwork.forEach(a=>{if(a.image)out.push({key:`art.${a.id}`,kind:'artwork',name:a.name||'Artwork',uri:a.image});if(a.clear)out.push({key:`artclear.${a.id}`,kind:'artwork',name:`${a.name||'Artwork'} · transparent`,uri:a.clear})});
  return out.map(m=>{const x=/^data:(image\/[a-z+]+);base64,(.+)$/i.exec(m.uri);return x?{...m,mime:x[1].toLowerCase(),b64:x[2]}:null}).filter(Boolean);
}
const mediaList=(pid,row)=>packMedia(row.published_data).map(m=>({key:m.key,kind:m.kind,name:m.name,mime:m.mime,bytes:Math.floor(m.b64.length*3/4),url:mediaUrl(pid,m.key)}));
app.get('/m/:pid/:key/:exp/:sig',async(req,reply)=>{
  const {pid,key,exp,sig}=req.params;
  if(!UUID_RE.test(String(pid))||!/^\d{9,11}$/.test(String(exp))||Number(exp)<Date.now()/1000)return reply.code(404).send({error:'This link has expired'});
  const want=Buffer.from(mediaSig(pid,key,exp)),got=Buffer.from(String(sig||''));
  if(want.length!==got.length||!timingSafeEqual(want,got))return reply.code(404).send({error:'Not found'});
  const row=(await pool.query('select published_data from tech_packs where product_id=$1 and published_at is not null',[pid])).rows[0];if(!row)return reply.code(404).send({error:'Not found'});
  const m=packMedia(row.published_data).find(x=>x.key===key);if(!m)return reply.code(404).send({error:'Not found'});
  return reply.type(m.mime).header('cache-control','private, max-age=300').header('content-security-policy',"default-src 'none'; style-src 'unsafe-inline'; sandbox").header('x-content-type-options','nosniff').send(Buffer.from(m.b64,'base64'));
});
app.get('/v1/admin/products/:id/tech-pack/media',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  if(!UUID_RE.test(String(req.params.id)))return reply.code(404).send({error:'Product not found'});
  const row=(await pool.query('select published_data,version from tech_packs where product_id=$1 and published_at is not null',[req.params.id])).rows[0];if(!row)return reply.code(404).send({error:'Publish the tech pack first'});
  return {version:row.version,media:mediaList(req.params.id,row)};
});
app.get('/v1/products/:id/tech-pack/media',{preHandler:authenticate},async(req,reply)=>{
  if(!UUID_RE.test(String(req.params.id)))return reply.code(404).send({error:'Tech pack not found'});
  const row=(await pool.query('select published_data,version from tech_packs where product_id=$1 and client_id=$2 and published_at is not null',[req.params.id,req.auth.clientId||null])).rows[0];if(!row)return reply.code(404).send({error:'Tech pack not found'});
  return {version:row.version,media:mediaList(req.params.id,row)};
});
// A customer's own store: the token is sealed in the database and opened only to make a call. A refused token marks the store for reconnecting instead of failing silently.
const tokenSeal=sealer(process.env);
const merchantOrigin=shop=>process.env.SHOPIFY_MERCHANT_ORIGIN?String(process.env.SHOPIFY_MERCHANT_ORIGIN).replace(/\/$/,''):`https://${shop}`;
const storeView=r=>({id:r.id,shop:r.shop,name:r.shop_name||r.shop,currency:r.currency||'',status:r.status,connectedAt:r.created_at,webhook:Boolean(r.webhook_ok),adminUrl:`https://admin.shopify.com/store/${String(r.shop).split('.')[0]}`});
async function storeExec(store){
  const token=tokenSeal.open(store.token_sealed);
  if(!token){await pool.query(`update client_shopify_stores set status='needs-reconnect',updated_at=now() where id=$1`,[store.id]).catch(()=>{});throw Object.assign(new Error(`Reconnect ${store.shop} from your hub: the saved connection can no longer be used.`),{statusCode:409,refused:true})}
  return merchantExec({shop:store.shop,token,origin:merchantOrigin(store.shop),version:process.env.SHOPIFY_API_VERSION||'2026-07',onRefused:()=>pool.query(`update client_shopify_stores set status='needs-reconnect',updated_at=now() where id=$1`,[store.id]).catch(()=>{})});
}
const liveStores=clientId=>pool.query(`select * from client_shopify_stores where client_id=$1 and status<>'removed' order by created_at`,[clientId]).then(r=>r.rows);
// ---- The published pack as a Shopify product ("Create on your Shopify store"). A preview says what will be made and what is missing; the export makes a DRAFT product
// with its options, variants (SKU, barcode, price, cost, weight, HS code, origin), pictures and specification metafields. Run again it updates the specification and adds
// what is new, and never removes or retitles anything. Staff run it through the store this server is connected to, or through a customer's connected store; a customer runs
// it through their own. The engine takes the Shopify call as a parameter, so it is the same code either way.
// Cost: Future Basics' own store gets the first price tier's unit cost; a customer's store gets what the customer pays (the wholesale price). Our internal cost never leaves.
async function shopifyExportContext(productId,{clientId=null,store=null}={}){
  const ctx=await loadAdminTechPack(productId);if(!ctx||!ctx.techPack)return {status:404,error:'Tech pack not found'};
  if(clientId&&ctx.product.client_id!==clientId)return {status:404,error:'Tech pack not found'};
  if(store&&store.client_id!==ctx.product.client_id)return {status:404,error:'Store not found'};
  if(!ctx.techPack.published_at)return {status:409,error:'Publish the tech pack first: the store gets the published version'};
  const tier=(await pool.query(`select ${store?'wholesale_cents':'unit_cost_cents'} as c from price_tiers where product_id=$1 and ${store?'wholesale_cents':'unit_cost_cents'} is not null order by min_quantity limit 1`,[productId])).rows[0];
  const pub=normalizeTechPack(ctx.techPack.published_data),media=packMedia(pub).map(m=>({key:m.key,kind:m.kind,name:m.name,mime:m.mime,url:mediaUrl(productId,m.key,6*3600)}));
  const estimate=globalThis.FBCommercial.costSummary(pub); // the customer's own landed-cost estimate fills the cost in their own store when there is no wholesale price
  const plan=buildShopifyExport({pack:pub,product:{title:ctx.product.title,client_slug:ctx.product.client_slug},version:ctx.techPack.version,cost:tier?Number(tier.c)/100:(store&&estimate.hasAny?estimate.landed:''),media,hubUrl:`${clientHubUrl}/tech-packs/${productId}`});
  const last=(await pool.query('select * from shopify_exports where product_id=$1 and store_id is not distinct from $2 order by created_at desc limit 1',[productId,store?store.id:null])).rows[0]||null;
  const linked=store?null:(await pool.query('select shopify_product_id from products where id=$1',[productId])).rows[0]?.shopify_product_id||null;
  return {ctx,plan,last,linked};
}
const shopifyAdminUrl=(gid,shop=null)=>`https://admin.shopify.com/store/${(shop?String(shop):(process.env.SHOPIFY_STORE_DOMAIN||'')).split('.')[0]}/products/${String(gid).split('/').pop()}`;
const exportRunning=new Set();
// Which store an export goes to. Staff: the server's own store unless they name one of the customer's; a customer: their own, the only one when they have one.
async function exportTarget(req){
  const asked=String((req.method==='GET'?req.query?.storeId:req.body?.storeId)||'');
  if(!asked&&!req.exportClient)return {store:null};
  if(asked){if(!UUID_RE.test(asked))return {error:'Store not found',status:404};const r=(await pool.query(`select * from client_shopify_stores where id=$1 and status<>'removed'`,[asked])).rows[0];if(!r||(req.exportClient&&r.client_id!==req.exportClient))return {error:'Store not found',status:404};return {store:r}}
  const all=await liveStores(req.exportClient);if(all.length===1)return {store:all[0]};
  return {error:all.length?'Choose which store to send it to':'Connect your Shopify store first (Your Shopify store, on your hub home)',status:409,none:!all.length};
}
function shopifyExportRoutes(path,pre,mine){
  const prep=async(req,reply)=>{
    if(!UUID_RE.test(String(req.params.id)))return reply.code(404).send({error:'Product not found'});
    req.exportClient=mine?req.auth.clientId||'':null;if(mine&&!req.exportClient)return reply.code(404).send({error:'Tech pack not found'});
  };
  app.get(path,{preHandler:[...pre,prep]},async(req,reply)=>{
    const t=await exportTarget(req);if(t.error&&t.status!==409)return reply.code(t.status).send({error:t.error});
    const store=t.store||null,c=await shopifyExportContext(req.params.id,{clientId:req.exportClient||null,store});if(c.error)return reply.code(c.status).send({error:c.error});
    const existing=c.last?{id:c.last.shopify_product_id}:null,owner=c.ctx.product.client_id,stores=(await liveStores(owner)).map(storeView);
    return {configured:mine?Boolean(store):shopifyConfigured()||Boolean(store),needsStore:Boolean(mine&&!store),appReady:appConfig(process.env).ready,store:store?storeView(store):null,stores,summary:planSummary(c.plan,existing),packVersion:c.ctx.techPack.version,
      last:c.last?{mode:c.last.mode,version:c.last.version,at:c.last.created_at,productId:c.last.shopify_product_id,adminUrl:shopifyAdminUrl(c.last.shopify_product_id,store?.shop),report:c.last.report}:null,
      behind:c.last?c.ctx.techPack.version>c.last.version:false,linkedElsewhere:!c.last&&Boolean(c.linked)?c.linked:null};
  });
  app.post(path,{preHandler:[...pre,prep]},async(req,reply)=>{
    const t=await exportTarget(req);if(t.error&&!(t.none&&req.body?.preview===true))return reply.code(t.status).send({error:t.error});
    const store=t.store||null,c=await shopifyExportContext(req.params.id,{clientId:req.exportClient||null,store});if(c.error)return reply.code(c.status).send({error:c.error});
    const existing=c.last?{id:c.last.shopify_product_id,lastPrices:c.last.last_prices||{}}:null;
    if(req.body?.preview===true)return {preview:true,summary:planSummary(c.plan,existing),issues:c.plan.issues};
    if(!store&&!shopifyConfigured())return reply.code(503).send({error:'Shopify is not connected'});
    if(!store&&!existing&&c.linked)return reply.code(409).send({error:'This product is already linked to a Shopify product that was made from its brief. Unlink it first, or export from the brief\'s own product.',linkedProductId:c.linked});
    if(store&&store.status!=='connected')return reply.code(409).send({error:`Reconnect ${store.shop} from your hub first.`});
    if(c.plan.errors.length)return reply.code(422).send({error:c.plan.errors[0].text,issues:c.plan.issues});
    const lock=`${c.ctx.product.id}:${store?store.id:'own'}`;if(exportRunning.has(lock))return reply.code(409).send({error:'An export of this pack to that store is already running'});
    exportRunning.add(lock);
    const where=store?` on ${store.shop}`:' on Shopify';let report;
    try{
      let exec=shopifyGraphql;if(store)exec=await storeExec(store);
      try{report=await exportToShopify({plan:c.plan,exec,existing})}
      catch(e){await pool.query(`insert into activities(client_id,product_id,actor_id,type,summary,metadata) values($1,$2,$3,'tech-pack',$4,$5)`,[c.ctx.product.client_id,c.ctx.product.id,req.auth.sub,`Shopify export of ${c.ctx.product.title}${store?where:''} failed: ${String(e.message).slice(0,200)}`,{techPackId:c.ctx.techPack.id,failed:true}]).catch(()=>{});return reply.code(e.statusCode||502).send({error:e.message,issues:e.issues||undefined})}
      await pool.query(`insert into shopify_exports(product_id,tech_pack_id,version,mode,shopify_product_id,report,last_prices,exported_by,store_id) values($1,$2,$3,$4,$5,$6,$7,$8,$9)`,[c.ctx.product.id,c.ctx.techPack.id,c.ctx.techPack.version,report.mode,report.productId,JSON.stringify({variants:report.variants,files:report.files,note:report.note||'',warnings:c.plan.warnings.map(w=>w.text)}),JSON.stringify(report.lastPrices),req.auth.sub,store?store.id:null]);
      if(!store&&report.mode==='create')await pool.query(`update products set shopify_product_id=$2,shopify_handle=$3,shopify_status=$4,shopify_synced_at=now(),updated_at=now() where id=$1`,[c.ctx.product.id,report.productId,report.handle,report.status]);
      await pool.query(`insert into activities(client_id,product_id,actor_id,type,summary,metadata) values($1,$2,$3,'tech-pack',$4,$5)`,[c.ctx.product.client_id,c.ctx.product.id,req.auth.sub,`Tech pack v${c.ctx.techPack.version} ${report.mode==='create'?'created a draft product':'updated the product'}${where} (${report.variants.created} new, ${report.variants.updated} updated variants)`,{techPackId:c.ctx.techPack.id,shopifyProductId:report.productId,mode:report.mode,storeId:store?store.id:null}]).catch(()=>{});
    }finally{exportRunning.delete(lock)}
    return reply.code(report.mode==='create'?201:200).send({report:{mode:report.mode,productId:report.productId,adminUrl:shopifyAdminUrl(report.productId,store?.shop),status:report.status,variants:report.variants,files:report.files,note:report.note||''},warnings:c.plan.warnings.map(w=>w.text),version:c.ctx.techPack.version});
  });
}
shopifyExportRoutes('/v1/admin/products/:id/tech-pack/shopify-export',[authenticate,adminOnly],false);
shopifyExportRoutes('/v1/products/:id/tech-pack/shopify-export',[authenticate],true);
registerHomeRoutes(app,{pool,authenticate,adminOnly});
registerTradingRoutes(app,{authenticate,adminOnly,staffAccess,env:process.env});
registerStaffAccessRoutes(app,{pool,authenticate,adminOnly,staffAccess,env:process.env,log:app.log});
registerCommerceRoutes(app,{pool,authenticate,adminOnly,tokenSeal,storeExec,liveStores,storeView:r=>({...storeView(r),status:r.status,shop:r.shop}),env:process.env,log:app.log,publicUrl:clientHubUrl,secret:process.env.JWT_SECRET||'dev',throttle});
// ---- A customer connects their own Shopify store. Authorization-code install: the hub asks for a single-use state tied to the customer and the shop, Shopify sends the
// merchant back with a signed query, and only a callback that proves the signature, the state and the shop trades its code for a token (sealed before it is stored).
const SHOPIFY_STATE_MINUTES=15;
const hubShopifyUrl=(q)=>`${clientHubUrl}/?${new URLSearchParams(q)}`;
app.get('/v1/shopify/stores',{preHandler:authenticate},async(req,reply)=>{
  if(!req.auth.clientId)return reply.code(404).send({error:'No client room on this session'});
  return {ready:appConfig(process.env).ready&&tokenSeal.ready,scopes:appConfig(process.env).scopes,stores:(await liveStores(req.auth.clientId)).map(storeView)};
});
// The start of an install, for the client (their own room) or for staff connecting a store for a room (back: where the callback returns them).
async function shopifyConnectStart(req,clientId,back=null){
  const cfg=appConfig(process.env);if(!cfg.ready||!tokenSeal.ready)return {error:'Connecting a store is not set up on this server yet',status:503};
  const shop=shopDomain(req.body?.shop);if(!shop)return {error:'Enter the store address, like my-store.myshopify.com',status:422};
  const mine=(await liveStores(clientId)).filter(x=>x.status==='connected').length;if(mine>=5)return {error:'Five stores is the limit for one room',status:409};
  const state=newState();await pool.query(`delete from shopify_oauth_states where expires_at<now()-interval '1 day'`).catch(()=>{});
  await pool.query(`insert into shopify_oauth_states(state,client_id,user_id,shop,expires_at,back_to) values($1,$2,$3,$4,now()+($5||' minutes')::interval,$6)`,[state,clientId,req.auth.sub,shop,String(SHOPIFY_STATE_MINUTES),back]);
  const redirectUri=process.env.SHOPIFY_APP_REDIRECT_URI||`${req.protocol}://${req.headers.host}/v1/shopify/callback`;
  return {url:authorizeUrl({shop,clientId:cfg.clientId,scopes:cfg.scopes,redirectUri,state}),shop};
}
app.post('/v1/shopify/connect',{preHandler:authenticate},async(req,reply)=>{
  if(!req.auth.clientId)return reply.code(404).send({error:'No client room on this session'});
  const out=await shopifyConnectStart(req,req.auth.clientId);if(out.error)return reply.code(out.status).send({error:out.error.replace('Enter the store','Enter your store')});
  return out;
});
// Staff send a room's wholesale prices to the client's store (src/store-price-routes.js), and can connect that store for the room
registerStorePriceRoutes(app,{pool,authenticate,adminOnly,storeExec,liveStores,storeView,log:app.log,connectStart:(req,cid)=>shopifyConnectStart(req,cid,`${workHubUrl}/clients/${cid}`)});
registerStoreRunRoutes(app,{pool,authenticate,adminOnly,storeExec,liveStores,storeView,log:app.log});
app.get('/v1/shopify/callback',async(req,reply)=>{
  const q=req.query||{},cfg=appConfig(process.env),back=(reason,extra={})=>reply.redirect(hubShopifyUrl({shopify:reason,...extra}));
  if(!cfg.ready||!tokenSeal.ready)return back('error',{why:'not-set-up'});
  if(!verifyOAuthQuery(q,cfg.secret))return back('error',{why:'bad-signature'});
  const shop=shopDomain(q.shop);if(!shop||shop!==String(q.shop||'').toLowerCase())return back('error',{why:'bad-shop'});
  const stamp=Number(q.timestamp);if(Number.isFinite(stamp)&&Math.abs(Date.now()/1000-stamp)>3600)return back('error',{why:'expired'});
  // used once: the update only matches a state that is unused, unexpired and for this shop
  const st=(await pool.query(`update shopify_oauth_states set used_at=now() where state=$1 and used_at is null and expires_at>now() and shop=$2 returning client_id,user_id,back_to`,[String(q.state||''),shop])).rows[0];
  if(!st)return back('error',{why:'state'});
  // staff who connected it for a room go back to that room in the console (an address we stored, never one from the query)
  const done=(reason,extra={})=>st.back_to?reply.redirect(`${st.back_to}?${new URLSearchParams({shopify:reason,...extra})}`):back(reason,extra);
  if(!q.code)return done('error',{why:'declined'});
  let got;try{got=await exchangeCode({shop,code:String(q.code),clientId:cfg.clientId,secret:cfg.secret,origin:merchantOrigin(shop)})}catch(e){app.log.warn({err:e.message,shop},'shopify install: code not accepted');return done('error',{why:'code'})}
  const need=['read_products','write_products'],granted=got.scope.split(',').map(x=>x.trim());
  if(need.some(x=>!granted.includes(x)&&!granted.includes(x.replace('read_','write_'))))return done('error',{why:'scopes'});
  const exec=merchantExec({shop,token:got.token,origin:merchantOrigin(shop),version:process.env.SHOPIFY_API_VERSION||'2026-07'});
  let info={name:shop,currency:''};try{const d=await exec(SHOP_INFO_QUERY);info={name:d.shop?.name||shop,currency:d.shop?.currencyCode||''}}catch(e){app.log.warn({err:e.message,shop},'shopify install: shop info not read')}
  const sealed=tokenSeal.seal(got.token);
  const row=(await pool.query(`insert into client_shopify_stores(client_id,shop,shop_name,currency,token_sealed,scope,status,connected_by) values($1,$2,$3,$4,$5,$6,'connected',$7)
    on conflict (client_id,shop) where status<>'removed' do update set shop_name=excluded.shop_name,currency=excluded.currency,token_sealed=excluded.token_sealed,scope=excluded.scope,status='connected',connected_by=excluded.connected_by,updated_at=now() returning id`,[st.client_id,shop,info.name,info.currency,sealed,got.scope,st.user_id])).rows[0];
  // tell us when the merchant removes the app (best effort: the next call finds out anyway)
  try{const uri=process.env.SHOPIFY_WEBHOOK_URL||`${req.protocol}://${req.headers.host}/shopify/webhooks`;const w=(await exec(UNINSTALL_WEBHOOK,{uri})).webhookSubscriptionCreate;
    await pool.query('update client_shopify_stores set webhook_ok=$2 where id=$1',[row.id,!(w.userErrors||[]).length||(w.userErrors||[]).some(e=>/already|taken/i.test(e.message))])}catch(e){app.log.warn({err:e.message,shop},'shopify install: uninstall webhook not registered')}
  await pool.query(`insert into activities(client_id,actor_id,type,summary,metadata) values($1,$2,'integration',$3,$4)`,[st.client_id,st.user_id,`Connected the Shopify store ${shop}`,{storeId:row.id,shop}]).catch(()=>{});
  return done('connected',{shop});
});
app.delete('/v1/shopify/stores/:id',{preHandler:authenticate},async(req,reply)=>{
  if(!req.auth.clientId||!UUID_RE.test(String(req.params.id)))return reply.code(404).send({error:'Store not found'});
  const r=(await pool.query(`update client_shopify_stores set status='removed',token_sealed=null,updated_at=now() where id=$1 and client_id=$2 and status<>'removed' returning shop`,[req.params.id,req.auth.clientId])).rows[0];if(!r)return reply.code(404).send({error:'Store not found'});
  await pool.query(`insert into activities(client_id,actor_id,type,summary,metadata) values($1,$2,'integration',$3,$4)`,[req.auth.clientId,req.auth.sub,`Disconnected the Shopify store ${r.shop}`,{shop:r.shop}]).catch(()=>{});
  return {ok:true,note:`${r.shop} is disconnected here. To remove the app from the store itself, open Apps in your Shopify admin.`};
});
// Shopify's webhooks are signed over the raw body, so this route (and only this one) keeps it. App uninstalled: the token is dead, so the store stops being usable.
// We hold no customer data of a store's customers, so the three privacy topics have nothing to send back or erase; shop/redact also drops our copy of the store.
app.post('/shopify/webhooks',{preParsing:async(req,_reply,payload)=>{const chunks=[];for await(const c of payload)chunks.push(c);req.rawBody=Buffer.concat(chunks);return Readable.from(req.rawBody)}},async(req,reply)=>{
  const cfg=appConfig(process.env);if(!verifyWebhook(req.rawBody,req.headers['x-shopify-hmac-sha256'],cfg.secret))return reply.code(401).send({error:'Bad signature'});
  const topic=String(req.headers['x-shopify-topic']||''),shop=shopDomain(req.headers['x-shopify-shop-domain']);
  if(shop&&(topic==='app/uninstalled'||topic==='shop/redact')){
    const gone=await pool.query(`update client_shopify_stores set status='removed',token_sealed=null,updated_at=now() where shop=$1 and status<>'removed' returning client_id,shop`,[shop]);
    for(const r of gone.rows)await pool.query(`insert into activities(client_id,type,summary,metadata) values($1,'integration',$2,$3)`,[r.client_id,`The Shopify store ${r.shop} removed the app`,{shop:r.shop,topic}]).catch(()=>{});
  }
  return reply.code(200).send({ok:true});
});
// Staff ask the client for the view the pack lacks (instead of publishing past the gate with a typed reason): a message in the project thread, an email, and a banner
// in the client's editor with a button that adds the view. The request clears itself the moment the picture is there.
app.post('/v1/admin/products/:id/tech-pack/request-views',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const ctx=await loadAdminTechPack(req.params.id);if(!ctx||!ctx.techPack)return reply.code(404).send({error:'Tech pack not found'});
  const missing=missingViews(ctx.techPack.data);if(!missing.length)return reply.code(409).send({error:'Both views are already in the pack'});
  const names=missing.join(' and '),title=ctx.product.title;
  const note=String(req.body?.note||'').trim().slice(0,400),link=`${clientHubUrl}/tech-packs/${ctx.product.id}`;
  await pool.query(`update tech_packs set view_request=$2 where id=$1`,[ctx.techPack.id,JSON.stringify({views:missing,at:new Date().toISOString(),by:req.auth.email||'Future Basics'})]);
  const text=`To finish your tech pack for ${title} we need a picture of the ${names} ${missing.length>1?'views':'view'}: a photo, a sketch or a screenshot of that side. Open the tech pack, go to Callouts and use "Add the ${missing[0]} view" (you can pick one from your saved files).${note?`\n\n${note}`:''}`;
  if(ctx.product.project_id)await pool.query(`insert into project_messages(project_id,client_id,author_id,author_role,body) values($1,$2,$3,'admin',$4)`,[ctx.product.project_id,ctx.product.client_id,req.auth.sub,text]).catch(()=>{});
  await pool.query(`insert into notifications(client_id,type,title,entity_type,entity_id) values($1,'tech-pack',$2,'product',$3)`,[ctx.product.client_id,`We need the ${names} ${missing.length>1?'views':'view'} for ${title}`,ctx.product.id]);
  await pool.query(`insert into activities(client_id,product_id,actor_id,type,summary,metadata) values($1,$2,$3,'tech-pack',$4,$5)`,[ctx.product.client_id,ctx.product.id,req.auth.sub,`Asked the client for the ${names} ${missing.length>1?'views':'view'} of ${title}`,{techPackId:ctx.techPack.id,views:missing}]).catch(()=>{});
  let emailed=false;
  if(ctx.product.client_slug!=='future-basics'&&ctx.product.client_contact_email){
    const first=String(ctx.product.client_contact_name||'').split(' ')[0]||'there';
    emailed=await sendHubEmail({to:ctx.product.client_contact_email,subject:`One more picture for your tech pack — ${title}`,html:hubEmailShell('One more picture for your tech pack',`<p>Hi ${emailEscape(first)},</p><p>To finish the tech pack for <strong>${emailEscape(title)}</strong> we need a picture of the <strong>${emailEscape(names)}</strong> ${missing.length>1?'views':'view'}: a photo, a sketch or a screenshot of that side. You can pick one from your saved files or upload it.</p>${note?`<p style="padding:14px 16px;border-left:3px solid #4bff9a;background:#f5f5f2;white-space:pre-wrap">${emailEscape(note)}</p>`:''}${hubButton(link,'Add the picture')}`)}).catch(()=>false);
  }
  return {requested:missing,emailed};
});
// What the team chose to tell the client about a newly published version. By default both: an email to the client's contact and a message in the project thread.
// copyTo: up to five more addresses that get the same email (the client's other people).
function publishNotifyOptions(input){
  const o=input&&typeof input==='object'?input:{},raw=Array.isArray(o.copyTo)?o.copyTo:String(o.copyTo||'').split(/[\s,;]+/);
  const copyTo=[...new Set(raw.map(x=>String(x||'').trim().toLowerCase()).filter(x=>/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(x)))].slice(0,5);
  return {email:o.email!==false,thread:o.thread!==false,copyTo,message:String(o.message||'').trim().slice(0,1000)};
}
async function notifyTechPackPublished({product,version,note,wanted,actor}){
  const out={email:{requested:wanted.email,sent:[],failed:[],skipped:null},thread:{requested:wanted.thread,posted:false,skipped:null},quiet:!wanted.email&&!wanted.thread};
  const internal=product.client_slug==='future-basics',title=product.title,first=String(product.client_contact_name||'').split(' ')[0]||'there';
  const link=`${clientHubUrl}/tech-packs/${product.id}`;
  // the email goes first, so the message in the thread can say it was sent
  if(!wanted.email)out.email.skipped='not-chosen';
  else if(internal)out.email.skipped='internal';
  else{
    const main=String(product.client_contact_email||'').trim().toLowerCase(),to=[...(main?[main]:[]),...wanted.copyTo.filter(x=>x!==main)];
    if(!to.length)out.email.skipped='no-contact-email';
    for(const addr of to){
      try{
        const ok=await sendHubEmail({to:addr,subject:`Tech pack v${version} is ready for your approval — ${title}`,
          html:hubEmailShell('A tech pack is ready for your approval',`<p>Hi ${emailEscape(addr===main?first:'there')},</p><p>Version ${version} of the tech pack for <strong>${emailEscape(title)}</strong> is published to your project room. Review the sketches and callouts, measurements, materials, construction, colours and artwork, then approve it in the <strong>Sign</strong> tab — your approval is what releases it to Future Basics and the factory.</p>${hubButton(link,'Review and approve')}${wanted.message?`<p style="white-space:pre-wrap">${emailEscape(wanted.message)}</p>`:''}${note?`<p style="padding:14px 16px;border-left:3px solid #4bff9a;background:#f5f5f2;white-space:pre-wrap">${emailEscape(note)}</p>`:''}<p style="font-size:12px;color:#717177">Sign in with your work email — no password, we send a six-digit code.</p>`),replyTo:actor?.email||intakeNotificationEmail});
        (ok?out.email.sent:out.email.failed).push(addr);
      }catch(error){out.email.failed.push(addr);app.log.error({error,productId:product.id},'Tech pack published but the client email failed')}
    }
  }
  if(!wanted.thread)out.thread.skipped='not-chosen';
  else if(internal)out.thread.skipped='internal';
  else if(!product.project_id)out.thread.skipped='no-project';
  else{
    try{
      const body=[`Tech pack v${version} for ${title} is published to your project room and ready for your review. Open it from the Tech packs tab, look through it, and approve it in the Sign tab.`,
        note&&`What changed: ${note}`,wanted.message,out.email.sent.length&&`We have also emailed ${out.email.sent.length>1?'a link to you and your team':'you a link'}.`].filter(Boolean).join('\n\n');
      await pool.query(`insert into project_messages(project_id,client_id,author_id,author_role,body) values($1,$2,$3,'admin',$4)`,[product.project_id,product.client_id,/^[0-9a-f-]{36}$/i.test(String(actor?.sub||''))?actor.sub:null,body.slice(0,5000)]);
      await pool.query(`update projects set updated_at=now() where id=$1`,[product.project_id]);
      await pool.query(`insert into notifications(client_id,type,title,entity_type,entity_id) values($1,'project-message',$2,'project',$3)`,[product.client_id,`Tech pack v${version} is ready: ${title}`,product.project_id]);
      out.thread.posted=true;
    }catch(error){out.thread.skipped='failed';app.log.error({error,productId:product.id},'Tech pack published but the project thread message failed')}
  }
  // the team's own record of who was told what
  const told=[out.email.sent.length&&`emailed ${out.email.sent.join(', ')}`,out.email.failed.length&&`the email to ${out.email.failed.join(', ')} did not send`,out.thread.posted&&'posted in the project thread'].filter(Boolean);
  await pool.query(`insert into activities(client_id,product_id,actor_id,type,summary,metadata) values($1,$2,$3,'tech-pack',$4,$5)`,
    [product.client_id,product.id,/^[0-9a-f-]{36}$/i.test(String(actor?.sub||''))?actor.sub:null,
     `${told.length?`Told the client about v${version} of ${title}: ${told.join('; ')}`:`Published v${version} of ${title} without telling the client${internal?' (internal room)':out.email.skipped==='no-contact-email'&&!out.thread.posted?' (no contact email)':''}`}`,{techPack:true,version,notify:out}]).catch(()=>{});
  return out;
}
app.post('/v1/admin/products/:id/tech-pack/publish',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const ctx=await loadAdminTechPack(req.params.id);if(!ctx)return reply.code(404).send({error:'Product not found'});
  if(!ctx.techPack)return reply.code(409).send({error:'Save the tech pack before publishing it'});
  let note=String(req.body?.note||'').trim().slice(0,500);
  const userNote=note; // what the team wrote about this version; the reason for publishing past a failed check stays on the version and is never sent to the client
  const notifyWanted=publishNotifyOptions(req.body?.notify);
  // the publish gate: ready, and checked by the independent spec check, or published anyway with a reason that is kept on the version
  const lastCheck=(await pool.query(`select status,score,verdict_label,pack_updated_at from tech_pack_checks where tech_pack_id=$1 order by created_at desc limit 1`,[ctx.techPack.id])).rows[0];
  const gate=publishGate(ctx.techPack.data,{threshold:LOOP_THRESHOLD(),checkRequired:aiEnabled(),
    check:lastCheck?{status:lastCheck.status,score:lastCheck.score,verdict:lastCheck.verdict_label,stale:Boolean(lastCheck.pack_updated_at&&new Date(ctx.techPack.updated_at)>new Date(lastCheck.pack_updated_at))}:null});
  const override=String(req.body?.override||'').trim().slice(0,500);
  if(cleanClientPack(ctx.techPack.client_pack)){gate.ok=true;gate.problems=[]}
  if(!gate.ok&&override.length<5){
    let started=false;
    if(aiEnabled()&&(!lastCheck||(lastCheck.status!=='pending'&&gate.problems.some(p=>/spec check has not run|changed after the last spec check/.test(p))))){const r=await startSpecCheck({...ctx.techPack},{trigger:'publish',actor:req.auth.sub}).catch(()=>null);started=Boolean(r?.id)}
    return reply.code(409).send({error:`Not ready to publish: ${gate.problems.join('; ')}${started?'. The spec check has started — try again in a minute.':''}`,problems:gate.problems,needsOverride:true,checkStarted:started,missingViews:missingViews(ctx.techPack.data)});
  }
  if(!gate.ok)note=[note,`Published before every check passed: ${override}`].filter(Boolean).join(' · ');
  let draftNow=ctx.techPack.data;
  { const ah=(await pool.query(`select h.*,p.title from tech_pack_heroes h join products p on p.id=h.product_id where h.tech_pack_id=$1 and h.status='approved' order by h.approved_at desc nulls last limit 1`,[ctx.techPack.id])).rows[0];
    const sk=normalizeTechPack(draftNow).sketches.find(x=>x.callouts.length&&!/^cutout-/.test(String(x.id||'')));
    if(ah&&sk&&!(sk.hero&&sk.hero.id===String(ah.id).replace(/-/g,'').slice(0,16))&&await placeCalloutsOnHero(ah))draftNow=(await pool.query('select data from tech_packs where id=$1',[ctx.techPack.id])).rows[0].data; }
  // every published pack carries a style number a factory can quote on a purchase order; one the team typed is kept
  { const d0=normalizeTechPack(draftNow);
    if(!d0.style.styleNumber){const n=(await pool.query(`select nextval('style_number_seq') n`)).rows[0].n;d0.style.styleNumber=`FB-${String(new Date().getFullYear()).slice(2)}-${String(n).padStart(4,'0')}`;await pool.query('update tech_packs set data=$2 where id=$1',[ctx.techPack.id,d0]);draftNow=d0} }
  const pubData=await withApprovedHero(ctx.techPack.id,normalizeTechPack(draftNow));pubData.clientPack=cleanClientPack(ctx.techPack.client_pack);
  // what changed since the version the factory already read, and which acknowledgements still stand (callouts whose words did not change)
  const prevData=ctx.techPack.published_data||null,changes=prevData?packDiff(prevData,pubData):[],diffSummaryText=prevData?diffSummary(changes):'',acks=prevData?carriedAcks(prevData,pubData,normalizeVerification(ctx.techPack.verification,ctx.techPack.version).acks):{};
  const client=await pool.connect();
  try{
    await client.query('begin');
    // The pack's row is locked before its pictures are stored, the same order every other write to a pack takes (the row, then pack_blobs). Publishing used to take
    // them the other way round, so a design change still being laid into the draft and a publish of the same pack could each wait for the other, and one was stopped.
    await client.query('select id from tech_packs where id=$1 for update',[ctx.techPack.id]);
    // A new version starts a fresh sign-off chain: both signatures reset and the pack unlocks; acknowledgements stay only for callouts that did not change.
    const row=(await client.query(`update tech_packs set version=version+1,status='published',published_data=$6::jsonb,published_at=now(),published_by=$2,updated_at=now(),ai_reviewed_at=coalesce(ai_reviewed_at,case when ai_status='done' then now() end),ai_reviewed_by=coalesce(ai_reviewed_by,case when ai_status='done' then $2::uuid end),
      verification=$5::jsonb,locked_at=null,
      revisions=revisions||jsonb_build_array(jsonb_build_object('version',version+1,'publishedAt',now(),'by',$3::text,'note',$4::text,'summary',$7::text,'changes',$8::jsonb))
      where id=$1 returning *`,[ctx.techPack.id,req.auth.sub,req.auth.email||'Future Basics',note,JSON.stringify({...emptyVerification(ctx.techPack.version+1),acks}),JSON.stringify(pubData),diffSummaryText,JSON.stringify(changes)])).rows[0];
    await client.query(`insert into tech_pack_versions(tech_pack_id,version,data,verification,note,published_by) values($1,$2,$3,$4,$5,$6)
      on conflict(tech_pack_id,version) do update set data=excluded.data,verification=excluded.verification,note=excluded.note,published_at=now(),published_by=excluded.published_by,locked_at=null`,
      [row.id,row.version,row.published_data,row.verification,note||null,req.auth.sub]);
    await client.query(`insert into activities(client_id,product_id,actor_id,type,summary,metadata) values($1,$2,$3,'tech-pack',$4,$5)`,
      [ctx.product.client_id,ctx.product.id,req.auth.sub,`Tech pack v${row.version} published for ${ctx.product.title}${gate.ok?'':' — with open checks: '+gate.problems.join('; ')}`,{techPackId:row.id,version:row.version,note,overridden:!gate.ok,problems:gate.problems}]);
    await client.query('commit');
    queueTechPackPdf(ctx.product.id,req.auth.sub);
    recordDraftEdits(row.id,'published').catch(()=>{});
    await flow(ctx.product.id,'pack-published',{actorId:req.auth.sub,note:`v${row.version}`});
    await flagRequote(ctx.product,ctx.techPack.published_data,row);
    await syncCardQuietly(ctx.product.id,row.published_data);
    await factoriesAfterPublish(row,ctx.product.title);
    // Telling the client: an email, and a message in the project thread (the Message Center here, the project thread in the client's hub). Each is the team's choice.
    const notify=await notifyTechPackPublished({product:ctx.product,version:row.version,note:userNote,wanted:notifyWanted,actor:req.auth});
    return {techPack:techPackPayload(row),clientNotified:notify.email.sent.length>0,notify};
  }catch(error){await client.query('rollback').catch(()=>{});throw error}finally{client.release()}
});
// Pictures made after a version was published (the hero image, the colourway pictures) are not in what the client and factories read. This puts the current ones
// into that published copy without a new version: nothing that is specified changes, so nobody has to sign again. A locked pack needs a new version instead.
app.post('/v1/admin/products/:id/tech-pack/refresh-pictures',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const ctx=await loadAdminTechPack(req.params.id);if(!ctx)return reply.code(404).send({error:'Product not found'});
  const tp=ctx.techPack;if(!tp?.published_at)return reply.code(409).send({error:'Publish the tech pack first: there is nothing published to update'});
  if(tp.locked_at)return reply.code(409).send({error:'This version is signed and locked. Publish a new version to change what the factory sees'});
  const draft=normalizeTechPack(tp.data),pub=normalizeTechPack(tp.published_data);
  const mine=draft.renderings.filter(r=>r.image&&!/^hero-/.test(String(r.id||'')));
  const heroOf=new Map(draft.sketches.filter(k=>k.hero).map(k=>[k.id,k]));
  const nextBase={...pub,renderings:mine,sketches:pub.sketches.map(k=>{const d=heroOf.get(k.id);if(!d)return k;return {...k,hero:d.hero,callouts:k.callouts.map(c=>{const o=d.callouts.find(y=>y.n===c.n);return o?{...c,hx:o.hx,hy:o.hy,hphoto:o.hphoto}:c})}})};
  const next=await withApprovedHero(tp.id,nextBase);
  const sig=d=>JSON.stringify([(d.renderings||[]).map(r=>r.id),d.sketches.map(k=>k.hero?k.hero.id:'')]),before=sig(pub),after=sig(next);
  if(before===after)return reply.send({updated:false,pictures:next.renderings.length,message:'The published pack already has the latest pictures'});
  const row=(await pool.query(`update tech_packs set published_data=$2::jsonb where id=$1 and locked_at is null returning *`,[tp.id,JSON.stringify(next)])).rows[0];
  if(!row)return reply.code(409).send({error:'This version was just locked. Publish a new version to change what the factory sees'});
  await pool.query(`update tech_pack_versions set data=$3::jsonb where tech_pack_id=$1 and version=$2`,[tp.id,tp.version,JSON.stringify(next)]).catch(()=>{});
  await pool.query(`insert into activities(client_id,product_id,actor_id,type,summary,metadata) values($1,$2,$3,'tech-pack',$4,$5)`,[ctx.product.client_id,ctx.product.id,req.auth.sub,`Pictures updated on tech pack v${tp.version} for ${ctx.product.title} (nothing specified changed)`,{techPackId:tp.id,version:tp.version,pictures:next.renderings.length}]).catch(()=>{});
  await syncCardQuietly(ctx.product.id,next);
  queueTechPackPdf(ctx.product.id,req.auth.sub);
  return {updated:true,pictures:next.renderings.length};
});
// A new version that changes what was priced (material, decoration, colourways, sizes) behind a live quote tells staff to re-quote.
async function flagRequote(product,before,row){
  try{
    if(!before)return false;
    const a=cardFieldsFromPack(before)||{},b=cardFieldsFromPack(row.published_data)||{},keys=['material','decoration_method','decoration_locations','colorways','sizes'];
    const changed=keys.filter(k=>JSON.stringify(a[k]??null)!==JSON.stringify(b[k]??null));if(!changed.length)return false;
    const q=(await pool.query(`select version,status from quotes where product_id=$1 and status in ('issued','accepted') order by version desc limit 1`,[product.id])).rows[0];if(!q)return false;
    const what=changed.map(k=>k.replace('_method','').replace('_',' ')).join(', ');
    await pool.query(`insert into notifications(client_id,type,title,entity_type,entity_id) values($1,'requote',$2,'product',$3)`,[product.client_id,`Tech pack v${row.version} for ${product.title} changed ${what} after quote v${q.version} was ${q.status} — check the price and re-quote if it moved`,product.id]);
    await pool.query(`insert into activities(client_id,product_id,type,summary,metadata) values($1,$2,'quote',$3,$4)`,[product.client_id,product.id,`Re-quote check: v${row.version} changed ${what} since quote v${q.version}`,{version:row.version,quoteVersion:q.version,changed}]);
    return true;
  }catch(e){app.log.warn({err:e.message,productId:product.id},'re-quote check failed');return false}
}
app.post('/v1/admin/products/:id/tech-pack/sign',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const ctx=await loadAdminTechPack(req.params.id);if(!ctx)return reply.code(404).send({error:'Product not found'});
  if(!ctx.techPack?.published_at)return reply.code(409).send({error:'Publish the tech pack before signing it'});
  const name=String(req.body?.name||'').trim().slice(0,120);if(!name)return reply.code(400).send({error:'Type your full name to sign'});
  const current=normalizeVerification(ctx.techPack.verification,ctx.techPack.version);
  if(current.brandSign)return reply.code(409).send({error:`Version ${ctx.techPack.version} is already signed by Future Basics`});
  if(!current.clientSign&&ctx.product.client_slug!=='future-basics')return reply.code(409).send({error:`${ctx.product.client_name} approves version ${ctx.techPack.version} before Future Basics signs`});
  const unpaid=(await pool.query(`select number from invoices where product_id=$1 and kind='deposit' and status='due' order by created_at desc limit 1`,[ctx.product.id])).rows[0];
  if(unpaid&&req.body?.skipDeposit!==true)return reply.code(409).send({error:`The sample deposit ${unpaid.number} is not paid yet — sign once it lands, or sign anyway if you have agreed otherwise`,depositDue:unpaid.number});
  const ink=await signatures.markFor(req.auth.sub).catch(()=>null); // the signer's handwritten signature, when they have one (src/signatures.js)
  const row=await updateVerification(ctx.techPack.id,ctx.techPack.version,v=>{v.brandSign={name,at:new Date().toISOString(),by:req.auth.email||'Future Basics',...(ink?{ink}:{})}});
  if(!row)return reply.code(409).send({error:'The tech pack changed while you were signing — reload and try again'});
  await pool.query(`insert into activities(client_id,product_id,actor_id,type,summary,metadata) values($1,$2,$3,'tech-pack',$4,$5)`,
    [ctx.product.client_id,ctx.product.id,req.auth.sub,`Tech pack v${row.version} signed by Future Basics (${name})`,{techPackId:row.id,version:row.version,locked:Boolean(row.locked_at)}]);
  await flow(ctx.product.id,row.locked_at?'pack-locked':'pack-signed',{actorId:req.auth.sub,note:`v${row.version}`});
  if(!row.locked_at)await factoriesAfterBrandSign(row.id,ctx.product.title,row.version);
  return {techPack:techPackPayload(row)};
});
// Future Basics has looked at what the assistants wrote for a customer's pack, and corrected what was off. Publishing the pack counts as checking it.
app.post('/v1/admin/products/:id/tech-pack/analysis-checked',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const ctx=await loadAdminTechPack(req.params.id);if(!ctx?.techPack)return reply.code(404).send({error:'Tech pack not found'});
  if(ctx.techPack.ai_status!=='done')return reply.code(409).send({error:'The assistants have not drafted this pack'});
  const on=req.body?.checked!==false;
  const row=(await pool.query(`update tech_packs set ai_reviewed_at=case when $2 then coalesce(ai_reviewed_at,now()) else null end,ai_reviewed_by=case when $2 then $3::uuid else null end where id=$1 returning *`,[ctx.techPack.id,on,req.auth.sub])).rows[0];
  if(on){recordDraftEdits(ctx.techPack.id,'checked').catch(()=>{});
    await pool.query(`insert into activities(client_id,product_id,actor_id,type,summary) values($1,$2,$3,'tech-pack',$4)`,[ctx.product.client_id,ctx.product.id,req.auth.sub,`Assistant analysis checked by Future Basics for ${ctx.product.title}`]).catch(()=>{})}
  return {aiReviewedAt:row.ai_reviewed_at||null};
});
app.post('/v1/admin/products/:id/tech-pack/shares',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const ctx=await loadAdminTechPack(req.params.id);if(!ctx)return reply.code(404).send({error:'Product not found'});
  if(!ctx.techPack?.published_at)return reply.code(409).send({error:'Publish the tech pack before sharing it with a factory'});
  const kind=req.body?.kind==='quote'?'quote':'review'; // a link for quotation needs no client approval: nothing is signed through it, and the client's name is not shown
  if(kind==='review'&&!normalizeVerification(ctx.techPack.verification,ctx.techPack.version).clientSign&&ctx.product.client_slug!=='future-basics')return reply.code(409).send({error:`${ctx.product.client_name} approves version ${ctx.techPack.version} before factory links are created`});
  // a factory already in the supplier list: its name and email are the defaults, and the link is tied to it
  let supplier=null;if(req.body?.supplierId){supplier=UUID_RE.test(String(req.body.supplierId))?(await pool.query('select id,name,contact_email from suppliers where id=$1',[req.body.supplierId])).rows[0]:null;if(!supplier)return reply.code(400).send({error:'That factory is not in the supplier list'})}
  const label=String(req.body?.label||supplier?.name||'').trim().slice(0,120);if(!label)return reply.code(400).send({error:'Give this link a label, e.g. the factory name'});
  const email=String(req.body?.email??supplier?.contact_email??'').trim().toLowerCase().slice(0,200)||null;
  const days=Math.min(365,Math.max(0,Math.round(Number(req.body?.expiresDays)||(kind==='quote'?30:0))));
  const token=randomBytes(24).toString('base64url');
  const row=(await pool.query(`insert into tech_pack_shares(tech_pack_id,token_hash,label,email,created_by,expires_at,kind,include_model,supplier_id)
    values($1,$2,$3,$4,$5,case when $6::int>0 then now()+make_interval(days=>$6::int) else null end,$7,$8,$9) returning *`,[ctx.techPack.id,hash(token),label,email,req.auth.sub,days,kind,req.body?.includeModel===true,supplier?.id||null])).rows[0];
  const url=`${clientHubUrl}/tp/${token}`;let emailed=false;
  if(email&&req.body?.sendEmail!==false){
    try{emailed=await sendHubEmail({to:email,replyTo:req.auth.email||intakeNotificationEmail,subject:kind==='quote'?`Request for quotation: ${ctx.product.title}`:`Tech pack for ${ctx.product.title} — please review and countersign`,
      html:kind==='quote'?hubEmailShell(`Request for quotation: ${ctx.product.title}`,`<p>Hello ${emailEscape(label)},</p><p>Future Basics would like a quotation for <strong>${emailEscape(ctx.product.title)}</strong>. Open the tech pack, then use the <strong>Quote</strong> tab to give your prices by quantity, minimum order, sample cost and lead time. No account is needed: this private link is yours, and it is free.</p>${hubButton(url,'Open the tech pack and quote')}<p style="font-size:12px;color:#717177">The page can switch language at the top. Reply to this email with any questions.</p>`):hubEmailShell(`Tech pack: ${ctx.product.title}`,`<p>Hello ${emailEscape(label)},</p><p>Future Basics is sharing the tech pack for <strong>${emailEscape(ctx.product.title)}</strong> (version ${ctx.techPack.version}). Please read every callout, acknowledge each one, then countersign to confirm you can make it to spec. No account is needed: this private link is yours.</p>${hubButton(url,'Open the tech pack')}<p style="font-size:12px;color:#717177">The page can switch language at the top. Reply to this email with any questions.</p>`)});
      if(emailed)await pool.query(`insert into activities(client_id,product_id,actor_id,type,summary) values($1,$2,$3,'tech-pack',$4)`,[ctx.product.client_id,ctx.product.id,req.auth.sub,`${kind==='quote'?'Quotation request':'Factory link'} for v${ctx.techPack.version} emailed to ${label} (${email})`]);
    }catch(e){app.log.warn({err:e.message,shareId:row.id},'factory link email not sent')}
  }
  return reply.code(201).send({share:shareRow(row),url,emailed});
});
// ---- Assigning a factory to a product: the product's supplier, a private link to the pack for it, and a factory page that lists everything assigned to it ----
async function ensureFactoryPage(supplierId){
  const sup=(await pool.query('select id,name,contact_email,page_epoch from suppliers where id=$1',[supplierId])).rows[0];if(!sup)return null;
  await pool.query('update suppliers set page_hash=$2 where id=$1 and page_hash is distinct from $2',[sup.id,hash(factoryPageToken(sup.id,sup.page_epoch))]);
  // every factory with a page also has a start link for its own customers: the partner record that carries the referral code
  let partner=(await pool.query('select id,code,lang from partners where supplier_id=$1 order by created_at limit 1',[sup.id])).rows[0];
  for(let i=0;i<5&&!partner;i++)partner=(await pool.query(`insert into partners(code,company,email,source,lang,supplier_id) values($1,$2,$3,'Factory page','en',$4) on conflict(code) do nothing returning id,code,lang`,[partnerCode(),sup.name,sup.contact_email||null,sup.id])).rows[0];
  return {...sup,url:`${clientHubUrl}/factory/${factoryPageToken(sup.id,sup.page_epoch)}`,partnerId:partner?.id||null,startUrl:partner?partnerLink(partner.code,partner.lang):null};
}
async function assignmentView(ctx){
  const sid=ctx.configuration?.supplier_id;if(!sid)return null;
  const sup=await ensureFactoryPage(sid);if(!sup)return null;
  const sh=ctx.techPack?(await pool.query(`select * from tech_pack_shares where tech_pack_id=$1 and supplier_id=$2 and assigned and revoked_at is null order by created_at desc limit 1`,[ctx.techPack.id,sid])).rows[0]:null;
  return {supplierId:sid,name:sup.name,email:sup.contact_email||'',mode:sh?.kind||null,active:Boolean(sh),shareId:sh?.id||null,pageUrl:sup.url,packUrl:sh?`${clientHubUrl}/tp/${factoryShareToken(sh.id)}`:null};
}
// ---- The client's own tech pack: a file the client made (a PDF, a spreadsheet, a picture), used in place of ours. Uploaded here or taken from the room's
// files (a copy, so deleting the room file leaves the pack whole). Publishing it puts it on the version, where the client and the assigned factory read it.
const PACK_EXT=new Set(['.pdf','.png','.jpg','.jpeg','.xlsx','.xls','.docx','.doc','.zip','.ai','.pptx','.csv']);
const sendPackFile=(reply,k,{download=false}={})=>reply.type(k.mime||'application/octet-stream').header('cache-control','no-store').header('content-disposition',`${download?'attachment':'inline'}; filename*=UTF-8''${encodeURIComponent(k.name)}`).send(createReadStream(join(uploadDir,k.storage)));
app.post('/v1/admin/products/:id/tech-pack/client-pack',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const ctx=await loadAdminTechPack(req.params.id);if(!ctx)return reply.code(404).send({error:'Product not found'});
  let pack=null;
  if(req.isMultipart()){
    const part=await req.file();if(!part)return reply.code(400).send({error:'Choose their tech pack file'});
    const name=cleanName(part.filename);if(!PACK_EXT.has(extname(name).toLowerCase())){part.file.resume();return reply.code(415).send({error:'Their tech pack can be a PDF, a spreadsheet, a Word or PowerPoint file, a picture, an AI file or a ZIP'})}
    const storage=`${randomBytes(18).toString('hex')}-${name}`,path=join(uploadDir,storage);
    try{await pipeline(part.file,createWriteStream(path,{flags:'wx'}))}catch(e){await unlink(path).catch(()=>{});throw e}
    if(part.file.truncated){await unlink(path).catch(()=>{});return reply.code(413).send({error:'That file is too large'})}
    pack={storage,name,size:part.file.bytesRead,mime:part.mimetype};
  }else{
    const f=await fileFor(pool,String(req.body?.fileId||''),{admin:true});
    if(!f||f.row.client_id!==ctx.product.client_id)return reply.code(404).send({error:'That file is not in this client\'s room'});
    const name=cleanName(f.row.original_name);if(!PACK_EXT.has(extname(name).toLowerCase()))return reply.code(415).send({error:'Their tech pack can be a PDF, a spreadsheet, a Word or PowerPoint file, a picture, an AI file or a ZIP'});
    const storage=`${randomBytes(18).toString('hex')}-${name}`;
    try{await copyFile(join(uploadDir,f.row.storage_name),join(uploadDir,storage))}catch{return reply.code(410).send({error:'That file is missing from storage: upload it again'})}
    pack={storage,name,size:Number(f.row.size_bytes)||0,mime:f.row.mime_type};
  }
  const k=cleanClientPack({...pack,at:new Date().toISOString(),only:req.body?.only!==false&&req.query?.only!=='0'});
  const row=(await pool.query(`insert into tech_packs(product_id,client_id,data,created_by,updated_by,client_pack) values($1,$2,'{}'::jsonb,$3,$3,$4::jsonb)
    on conflict(product_id) do update set client_pack=excluded.client_pack,updated_by=excluded.updated_by,updated_at=now() returning *`,[ctx.product.id,ctx.product.client_id,req.auth.sub,JSON.stringify(k)])).rows[0];
  await pool.query(`insert into activities(client_id,product_id,actor_id,type,summary) values($1,$2,$3,'tech-pack',$4)`,[ctx.product.client_id,ctx.product.id,req.auth.sub,`The client's own tech pack added: ${k.name}`]).catch(()=>{});
  return reply.code(201).send({techPack:techPackPayload(row)});
});
app.patch('/v1/admin/products/:id/tech-pack/client-pack',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const ctx=await loadAdminTechPack(req.params.id);const k=cleanClientPack(ctx?.techPack?.client_pack);if(!k)return reply.code(404).send({error:'There is no client tech pack on this product'});
  const row=(await pool.query('update tech_packs set client_pack=$2::jsonb,updated_at=now() where id=$1 returning *',[ctx.techPack.id,JSON.stringify({...k,only:req.body?.only!==false})])).rows[0];
  return {techPack:techPackPayload(row)};
});
app.delete('/v1/admin/products/:id/tech-pack/client-pack',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const ctx=await loadAdminTechPack(req.params.id);if(!ctx?.techPack)return reply.code(404).send({error:'Product not found'});
  // the file stays on disk: a published version may still carry it
  const row=(await pool.query('update tech_packs set client_pack=null,updated_at=now() where id=$1 returning *',[ctx.techPack.id])).rows[0];
  await pool.query(`insert into activities(client_id,product_id,actor_id,type,summary) values($1,$2,$3,'tech-pack',$4)`,[ctx.product.client_id,ctx.product.id,req.auth.sub,'The client\'s own tech pack taken off the working copy']).catch(()=>{});
  return {techPack:techPackPayload(row)};
});
app.get('/v1/admin/products/:id/tech-pack/client-pack',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const ctx=await loadAdminTechPack(req.params.id);const k=cleanClientPack(ctx?.techPack?.client_pack);if(!k)return reply.code(404).send({error:'Not found'});
  return sendPackFile(reply,k,{download:req.query?.download==='1'});
});
app.get('/v1/products/:id/tech-pack/client-pack',{preHandler:authenticate},async(req,reply)=>{
  if(!UUID_RE.test(String(req.params.id)))return reply.code(404).send({error:'Not found'});
  const row=(await pool.query(`select published_data from tech_packs where product_id=$1 and client_id=$2 and published_at is not null`,[req.params.id,req.auth.clientId])).rows[0];
  const k=cleanClientPack(row?.published_data?.clientPack);if(!k)return reply.code(404).send({error:'Not found'});
  return sendPackFile(reply,k,{download:req.query?.download==='1'});
});
app.get('/v1/tp/:token/client-pack',async(req,reply)=>{
  const {row,error}=await loadShareByToken(req.params.token);if(error)return reply.code(error.code).send({error:error.message});
  const k=cleanClientPack(row.published_data?.clientPack);if(!k)return reply.code(404).send({error:'Not found'});
  return sendPackFile(reply,k,{download:req.query?.download==='1'});
});
app.post('/v1/admin/products/:id/tech-pack/factory',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const ctx=await loadAdminTechPack(req.params.id);if(!ctx)return reply.code(404).send({error:'Product not found'});
  const sid=req.body?.supplierId||null,mode=req.body?.mode==='review'?'review':'quote';
  if(sid&&!UUID_RE.test(String(sid)))return reply.code(400).send({error:'That factory is not in the supplier list'});
  if(sid){
    if(!ctx.techPack?.published_at)return reply.code(409).send({error:'Publish the tech pack before assigning a factory: it is what the factory will see'});
    if(mode==='review'&&!normalizeVerification(ctx.techPack.verification,ctx.techPack.version).clientSign&&ctx.product.client_slug!=='future-basics')return reply.code(409).send({error:`${ctx.product.client_name} approves version ${ctx.techPack.version} before a factory can read and sign it. Assign it for quotation now, and switch it to produce once they approve.`});
  }
  const sup=sid?(await pool.query('select id,name from suppliers where id=$1',[sid])).rows[0]:null;if(sid&&!sup)return reply.code(400).send({error:'That factory is not in the supplier list'});
  const db=await pool.connect();let share=null;
  try{
    await db.query('begin');
    // whoever held this pack's assigned link before loses it: a new factory, or the same one switched between quote and produce
    const old=(await db.query(`select id,supplier_id,kind from tech_pack_shares where tech_pack_id=$1 and assigned and revoked_at is null`,[ctx.techPack?.id||null])).rows;
    const keep=sup?old.find(x=>x.supplier_id===sup.id&&x.kind===mode):null;
    for(const o of old)if(!keep||o.id!==keep.id)await db.query('update tech_pack_shares set revoked_at=now() where id=$1',[o.id]);
    if(sup&&!keep){
      const id=randomUUID();
      share=(await db.query(`insert into tech_pack_shares(id,tech_pack_id,token_hash,label,email,created_by,kind,supplier_id,assigned) values($1,$2,$3,$4,null,$5,$6,$7,true) returning *`,[id,ctx.techPack.id,hash(factoryShareToken(id)),sup.name,req.auth.sub,mode,sup.id])).rows[0];
    }
    if(sup)await db.query(`insert into product_configurations(product_id,supplier_id) values($1,$2) on conflict(product_id) do update set supplier_id=excluded.supplier_id,updated_at=now()`,[ctx.product.id,sup.id]);
    else await db.query('update product_configurations set supplier_id=null,updated_at=now() where product_id=$1',[ctx.product.id]);
    await db.query(`insert into activities(client_id,product_id,actor_id,type,summary) values($1,$2,$3,'tech-pack',$4)`,[ctx.product.client_id,ctx.product.id,req.auth.sub,sup?`Factory assigned: ${sup.name} (${mode==='review'?'to read and sign':'for quotation'})`:'Factory unassigned']);
    await db.query('commit');
  }catch(e){await db.query('rollback').catch(()=>{});throw e}finally{db.release()}
  let emailed=false;
  if(share&&req.body?.email!==false)emailed=await emailFactoryShare(share.id,mode==='review'?{subject:`Tech pack to read and countersign: ${ctx.product.title}`,intro:`<p>Future Basics has assigned you the tech pack for <strong>${emailEscape(ctx.product.title)}</strong> to produce. Read it, acknowledge each callout and countersign once Future Basics has signed. Everything assigned to you is on your page.</p>`,button:'Open the tech pack'}:{subject:`Request for quotation: ${ctx.product.title}`,intro:`<p>Future Basics would like a quotation for <strong>${emailEscape(ctx.product.title)}</strong>. Open the tech pack, then use the <strong>Quote</strong> tab to give your prices by quantity, minimum order, sample cost and lead time.</p>`,button:'Open the tech pack and quote'});
  const fresh=await loadAdminTechPack(req.params.id);
  return reply.code(sup?201:200).send({assignment:await assignmentView(fresh),emailed});
});
// The factory page link can be sent to the factory from here, or switched off and replaced.
app.post('/v1/admin/suppliers/:id/factory-page/:action',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  if(!UUID_RE.test(String(req.params.id))||!['rotate','email'].includes(req.params.action))return reply.code(404).send({error:'Not found'});
  if(req.params.action==='rotate')await pool.query('update suppliers set page_epoch=page_epoch+1 where id=$1',[req.params.id]);
  const sup=await ensureFactoryPage(req.params.id);if(!sup)return reply.code(404).send({error:'Supplier not found'});
  if(req.params.action==='rotate')return {pageUrl:sup.url};
  const to=String(req.body?.email||sup.contact_email||'').trim().toLowerCase();if(!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(to))return reply.code(400).send({error:'Add an email for this factory first'});
  try{
    const sent=await sendHubEmail({to,replyTo:req.auth.email||intakeNotificationEmail,subject:'Your Future Basics page: tech packs for you',html:hubEmailShell('Your tech packs',`<p>Hello ${emailEscape(sup.name)},</p><p>Every tech pack Future Basics has sent you is on one private page: open one to read it, ask for a quotation price, or confirm you can make it. No account is needed, it is free, and the page can switch language at the top.</p>${hubButton(sup.url,'Open your page')}<p style="font-size:12px;color:#717177">Keep this link private. Reply to this email with any questions.</p>`)});
    if(!sent)return reply.code(502).send({error:'The email could not be sent. Copy the link and send it yourself.'});
  }catch{return reply.code(502).send({error:'The email could not be sent. Copy the link and send it yourself.'})}
  return {emailed:true,to};
});
// The factory's own page: what is assigned to it, and where each pack stands.
app.get('/v1/factory/:token',async(req,reply)=>{
  if(!throttle(`factorypage:${req.ip}`,{limit:300,windowMs:3600_000}))return reply.code(429).send({error:'Too many requests: try again in a while'});
  const sup=(await pool.query('select id,name,page_epoch from suppliers where page_hash=$1',[hash(String(req.params.token||''))])).rows[0];
  if(!sup||factoryPageToken(sup.id,sup.page_epoch)!==String(req.params.token))return reply.code(404).send({error:'This factory page link is not valid'});
  const page=await ensureFactoryPage(sup.id);
  // the customers who started a tech pack through this factory's link: a pack they have had published gets a quotation link for this factory,
  // made the first time the page is opened after it was published. Their names are never given out.
  const referred=page.partnerId?(await pool.query(`select tp.id tp_id,p.title from clients c join products p on p.client_id=c.id join tech_packs tp on tp.product_id=p.id
    where c.acquisition->>'partnerId'=$1 and tp.published_at is not null
    and not exists(select 1 from projects ap where ap.id=p.project_id and (ap.archived_at is not null or ap.status in ('archive','archived'))) limit 200`,[String(page.partnerId)])).rows:[];
  if(referred.length){
    const ids=referred.map(r=>r.tp_id),have=new Set((await pool.query('select tech_pack_id from tech_pack_shares where supplier_id=$1 and referral and tech_pack_id=any($2::uuid[])',[sup.id,ids])).rows.map(r=>r.tech_pack_id));
    for(const id of ids)if(!have.has(id)){const sid=randomUUID();await pool.query(`insert into tech_pack_shares(id,tech_pack_id,token_hash,label,kind,supplier_id,referral) values($1,$2,$3,$4,'quote',$5,true) on conflict do nothing`,[sid,id,hash(factoryShareToken(sid)),sup.name,sup.id]).catch(()=>{})}
  }
  const counts=page.partnerId?(await pool.query(`select count(*)::int started from clients c join products p on p.client_id=c.id join tech_packs tp on tp.product_id=p.id where c.acquisition->>'partnerId'=$1`,[String(page.partnerId)])).rows[0]:{started:0};
  const rows=(await pool.query(`select s.id share_id,s.kind,s.referral,s.waived_at,s.created_at assigned_at,tp.id tp_id,tp.version,tp.verification,tp.locked_at,tp.updated_at,p.id product_id,p.title,c.name client_name,q.updated_at quoted_at,
      (select count(*)::int from factory_messages m where m.share_id=s.id and m.author_role='admin' and m.factory_read_at is null) unread
    from tech_pack_shares s join tech_packs tp on tp.id=s.tech_pack_id join products p on p.id=tp.product_id join clients c on c.id=p.client_id
    left join factory_quotes q on q.share_id=s.id
    where s.supplier_id=$1 and (s.assigned or s.referral) and s.revoked_at is null and (s.expires_at is null or s.expires_at>now()) and tp.published_at is not null
    and not exists(select 1 from projects ap where ap.id=p.project_id and (ap.archived_at is not null or ap.status in ('archive','archived')))
    order by s.created_at desc limit 300`,[sup.id])).rows;
  const assignedPacks=new Set(rows.filter(r=>!r.referral).map(r=>r.tp_id)); // a pack that is both assigned and referred is listed once, as assigned
  const listed=rows.filter(r=>!r.referral||!assignedPacks.has(r.tp_id));
  const stateOf=r=>{const v=normalizeVerification(r.verification,r.version);return r.kind==='quote'?(r.quoted_at?'quoted':r.waived_at?'closed':'needs-quote'):(r.locked_at||v.factorySign?'signed':'to-review')};
  const needsAction=listed.filter(r=>{const st=stateOf(r);return st==='needs-quote'||st==='to-review'||r.unread>0}).length;
  return {factory:sup.name,startLink:page.startUrl,fairLink:await fairLinkFor(sup.id),started:counts.started,needsAction,files:(await listFactoryFiles(pool,sup.id)).map(f=>({...f,url:`/v1/factory/${encodeURIComponent(req.params.token)}/files/${encodeURIComponent(f.id)}`})),packs:listed.map(r=>{
    const v=normalizeVerification(r.verification,r.version),quote=r.kind==='quote';
    const state=quote?(r.quoted_at?'quoted':r.waived_at?'closed':'needs-quote'):(r.locked_at||v.factorySign?'signed':'to-review');
    return {unread:r.unread||0,title:r.title,version:r.version,kind:r.kind,origin:r.referral?'referral':'assigned',client:quote?'':r.client_name,state,quotedAt:r.quoted_at,assignedAt:r.assigned_at,image:`/r/${r.product_id}/${renderingSig(r.product_id)}.jpg`,href:`/tp/${factoryShareToken(r.share_id)}`}})};
});
app.get('/v1/factory/:token/files/:fid',async(req,reply)=>{
  if(!throttle(`factorypage:${req.ip}`,{limit:300,windowMs:3600_000}))return reply.code(429).send({error:'Too many requests: try again in a while'});
  const sup=(await pool.query('select id,page_epoch from suppliers where page_hash=$1',[hash(String(req.params.token||''))])).rows[0];
  if(!sup||factoryPageToken(sup.id,sup.page_epoch)!==String(req.params.token))return reply.code(404).send({error:'This factory page link is not valid'});
  const f=await fileFor(pool,decodeURIComponent(req.params.fid),{supplierId:sup.id});if(!f)return reply.code(404).send({error:'File not found'});
  return reply.type(f.row.mime_type||'application/octet-stream').header('cache-control','no-store').header('content-disposition',`attachment; filename*=UTF-8''${encodeURIComponent(f.row.original_name)}`).send(createReadStream(join(uploadDir,f.row.storage_name)));
});
app.get('/factory/:token',(_req,reply)=>reply.header('cache-control','no-store, max-age=0').header('referrer-policy','no-referrer').type('text/html').send(readFileSync(new URL('./factory.html',import.meta.url),'utf8')));
// Staff decide, link by link, whether this factory may see and download the 3D shape. Off by default; it can be switched either way at any time.
app.patch('/v1/admin/tech-pack-shares/:id',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  if(!UUID_RE.test(String(req.params.id))||typeof req.body?.includeModel!=='boolean')return reply.code(400).send({error:'Say whether this link includes the 3D shape'});
  const row=(await pool.query('update tech_pack_shares set include_model=$2 where id=$1 returning *',[req.params.id,req.body.includeModel])).rows[0];
  if(!row)return reply.code(404).send({error:'Share link not found'});
  await pool.query(`insert into activities(client_id,product_id,actor_id,type,summary) select tp.client_id,tp.product_id,$2,'tech-pack',$3 from tech_packs tp where tp.id=$1`,[row.tech_pack_id,req.auth.sub,`3D shape ${row.include_model?'opened to':'hidden from'} ${row.label}`]).catch(()=>{});
  return {share:shareRow(row)};
});
app.delete('/v1/admin/tech-pack-shares/:id',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const row=(await pool.query('update tech_pack_shares set revoked_at=coalesce(revoked_at,now()) where id=$1 returning *',[req.params.id])).rows[0];
  if(!row)return reply.code(404).send({error:'Share link not found'});
  return {share:shareRow(row)};
});
app.get('/v1/products/:id/tech-pack',{preHandler:authenticate},async(req,reply)=>{
  if(!/^[0-9a-f-]{36}$/i.test(req.params.id))return reply.code(404).send({error:'Tech pack not found'});
  const row=(await pool.query(`select tp.product_id,tp.version,tp.published_data,tp.published_at,tp.revisions,tp.verification,tp.locked_at,p.title,p.product_type,p.shopify_image_url,p.shopify_image_alt,c.name client_name,pr.name project_name,p.project_id
    from tech_packs tp join products p on p.id=tp.product_id join clients c on c.id=p.client_id left join projects pr on pr.id=p.project_id
    where tp.product_id=$1 and tp.client_id=$2 and tp.published_at is not null
    and not exists(select 1 from projects ap where ap.id=p.project_id and (ap.archived_at is not null or ap.status in ('archive','archived')))`,[req.params.id,req.auth.clientId])).rows[0];
  if(!row)return reply.code(404).send({error:'Tech pack not found'});
  return publishedTechPackView(row,{audience:'client'});
});

// ---- the pack as a spreadsheet: one workbook, or one sheet as CSV (src/pack-sheets.js). Built for whoever is asking: a factory gets no costs and no retail price. ----
function sendPackSheets(reply,{data,title,version,audience,format,sheet}){
  const sheets=packSheets(normalizeTechPack(data),{audience,title});
  reply.header('cache-control','no-store');
  if(String(format||'').toLowerCase()==='csv'){
    const key=SHEET_KEYS[String(sheet||'materials').toLowerCase()],sh=sheets.find(x=>x.name===key);
    if(!sh)return reply.code(404).send({error:'That sheet is not in this pack'});
    return reply.header('content-disposition',`attachment; filename="${exportName(`${title} ${key}`,version,'.csv')}"`).type('text/csv; charset=utf-8').send(toCsv(sh));
  }
  return reply.header('content-disposition',`attachment; filename="${exportName(title,version,'.xlsx')}"`).type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').send(toXlsx(sheets));
}
app.get('/v1/products/:id/tech-pack/export',{preHandler:authenticate},async(req,reply)=>{
  if(!/^[0-9a-f-]{36}$/i.test(req.params.id))return reply.code(404).send({error:'Tech pack not found'});
  if(req.auth.role==='admin'&&!req.auth.preview)return reply.code(403).send({error:'Staff download from the work console'});
  const row=(await pool.query(`select tp.version,tp.published_data,p.title from tech_packs tp join products p on p.id=tp.product_id
    where tp.product_id=$1 and tp.client_id=$2 and tp.published_at is not null
    and not exists(select 1 from projects ap where ap.id=p.project_id and (ap.archived_at is not null or ap.status in ('archive','archived')))`,[req.params.id,req.auth.clientId])).rows[0];
  if(!row)return reply.code(404).send({error:'Tech pack not found'});
  return sendPackSheets(reply,{data:row.published_data,title:row.title,version:row.version,audience:'client',format:req.query?.format,sheet:req.query?.sheet});
});
app.get('/v1/products/:id/tech-pack/draft/export',{preHandler:authenticate},async(req,reply)=>{
  if(req.auth.role!=='client')return reply.code(403).send({error:'Client drafts are downloaded from the client hub'});
  const row=await loadClientDraft(req.params.id,req.auth.clientId);if(!row)return reply.code(404).send({error:'Tech pack draft not found'});
  return sendPackSheets(reply,{data:row.data,title:row.title,version:'draft',audience:'client',format:req.query?.format,sheet:req.query?.sheet});
});
app.get('/v1/admin/products/:id/tech-pack/export',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const ctx=await loadAdminTechPack(req.params.id);if(!ctx||!ctx.techPack)return reply.code(404).send({error:'Tech pack not found'});
  const live=Boolean(ctx.techPack.published_at)&&req.query?.live==='1';
  return sendPackSheets(reply,{data:live?ctx.techPack.published_data:ctx.techPack.data,title:ctx.product.title,version:live?ctx.techPack.version:'working',audience:'client',format:req.query?.format,sheet:req.query?.sheet});
});
app.get('/v1/tp/:token/export',async(req,reply)=>{
  if(!throttle(`tpexport:${req.ip}`,{limit:120,windowMs:3600_000}))return reply.code(429).send({error:'Too many downloads: try again in a while'});
  const {row,error}=await loadShareByToken(req.params.token);if(error)return reply.code(error.code).send({error:error.message});
  const data=normalizeTechPack(publishedTechPackView(row,{audience:'factory',shareLabel:row.share_label}).techPack.data);
  if(row.quote)data.style={...data.style,designer:''}; // a quotation link never carries the client's name
  return sendPackSheets(reply,{data,title:row.title,version:row.version,audience:'factory',format:req.query?.format,sheet:req.query?.sheet});
});
// the production package (src/factory-package.js): the pack as the factory sees it (PDF, workbook, its pictures) and, when it was designed in the Lab,
// every production file the Lab makes for it: separations and films, stitch files, job sheets, vectors, the decoration sheet, the pattern and the last
async function factoryPackage({productId,packData,title,version,publishedAt,revisions=[],verification=null,lockedAt=null,clientPack=null}){
  const ck=cleanClientPack(clientPack),clientFile=ck?{name:ck.name,only:ck.only,data:await readFile(join(uploadDir,ck.storage)).catch(()=>null)}:null;
  const data=normalizeTechPack(packData),c=(await pool.query(`select c.id,(select updated_at from lab_flats f where f.concept_id=c.id) flats_at,(select updated_at from lab_patterns p where p.concept_id=c.id) pattern_at,(select updated_at from lab_assemblies a where a.concept_id=c.id) assembly_at from lab_concepts c where c.product_id=$1 order by c.updated_at desc limit 1`,[productId])).rows[0];
  let lab=null;
  if(c){const a=await labFlats.productionFiles(c.id).catch(e=>({files:[],notes:[`Decoration files could not be made (${String(e.message).slice(0,120)})`]})),b=await labPattern.productionFiles(c.id).catch(e=>({files:[],notes:[`Pattern files could not be made (${String(e.message).slice(0,120)})`]})),g=await labAssembly.productionFiles(c.id).catch(e=>({files:[],notes:[`Engineering files could not be made (${String(e.message).slice(0,120)})`]}));
    const changed=[c.flats_at,c.pattern_at,c.assembly_at].some(t=>t&&publishedAt&&new Date(t)>new Date(publishedAt));
    lab={files:[...a.files,...b.files,...g.files],notes:[...a.notes,...b.notes,...g.notes],stale:changed}}
  const pdf=await techPackPdf({pack:data,product:{title},version,publishedAt,verification:verification?normalizeVerification(verification,version):null,revisions:(Array.isArray(revisions)?revisions:[]).filter(r=>r.version<=version),lockedAt}).catch(e=>{app.log.warn({err:e.message},'production package: the PDF could not be made');return null});
  return buildFactoryPackage({data,title,version,publishedAt,pdf,sheets:toXlsx(packSheets(data,{audience:'factory',title})),lab,clientFile:clientFile?.data?clientFile:null});
}
const sendPackage=(reply,p)=>reply.header('content-type','application/zip').header('content-disposition',`attachment; filename="${p.name}"`).header('cache-control','no-store').send(p.zip);
app.get('/v1/tp/:token/package.zip',async(req,reply)=>{
  if(!throttle(`tppackage:${req.ip}`,{limit:30,windowMs:3600_000}))return reply.code(429).send({error:'Too many downloads: try again in a while'});
  const {row,error}=await loadShareByToken(req.params.token);if(error)return reply.code(error.code).send({error:error.message});
  const v=publishedTechPackView(row,{audience:'factory',shareLabel:row.share_label}).techPack,data=v.data;
  if(row.quote)data.style={...data.style,designer:''}; // a quotation link never carries the client's name
  return sendPackage(reply,await factoryPackage({productId:row.product_id,packData:data,title:row.title,version:row.version,publishedAt:row.published_at,revisions:row.quote?[]:row.revisions,verification:row.quote?null:row.verification,lockedAt:row.locked_at,clientPack:row.published_data?.clientPack}));
});
// the client's own copy: the same package their factory gets from its link, to keep or to send on by hand (the published version only)
app.get('/v1/products/:id/tech-pack/package.zip',{preHandler:authenticate},async(req,reply)=>{
  if(!/^[0-9a-f-]{36}$/i.test(req.params.id))return reply.code(404).send({error:'Tech pack not found'});
  if(req.auth.role==='admin'&&!req.auth.preview)return reply.code(403).send({error:'Staff download from the work console'});
  if(!throttle(`clientpackage:${req.auth.clientId}`,{limit:30,windowMs:3600_000}))return reply.code(429).send({error:'Too many downloads: try again in a while'});
  const row=(await pool.query(`select tp.version,tp.published_data,tp.published_at,tp.revisions,tp.verification,tp.locked_at,p.title from tech_packs tp join products p on p.id=tp.product_id
    where tp.product_id=$1 and tp.client_id=$2 and tp.published_at is not null
    and not exists(select 1 from projects ap where ap.id=p.project_id and (ap.archived_at is not null or ap.status in ('archive','archived')))`,[req.params.id,req.auth.clientId])).rows[0];
  if(!row)return reply.code(404).send({error:'The production package is made from the published pack: once v1 is published it is here'});
  const data=publishedTechPackView(row,{audience:'factory'}).techPack.data;
  return sendPackage(reply,await factoryPackage({productId:req.params.id,packData:data,title:row.title,version:row.version,publishedAt:row.published_at,revisions:row.revisions,verification:row.verification,lockedAt:row.locked_at,clientPack:row.published_data?.clientPack}));
});
// the same package from the work console, made from the published version: what the factory gets, to check it or send it on
app.get('/v1/admin/products/:id/tech-pack/package.zip',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const ctx=await loadAdminTechPack(req.params.id);if(!ctx?.techPack?.published_at)return reply.code(409).send({error:'Publish the tech pack first: the package is made from the published version'});
  const tp=ctx.techPack,data=publishedTechPackView(tp,{audience:'factory'}).techPack.data;
  return sendPackage(reply,await factoryPackage({productId:ctx.product.id,packData:data,title:ctx.product.title,version:tp.version,publishedAt:tp.published_at,revisions:tp.revisions,verification:tp.verification,lockedAt:tp.locked_at,clientPack:tp.published_data?.clientPack}));
});
app.get('/r/:id/:sig',async(req,reply)=>{
  const id=String(req.params.id),sig=String(req.params.sig).replace(/\.jpe?g$/i,'');
  if(!/^[0-9a-f-]{36}$/i.test(id)||sig!==renderingSig(id))return reply.code(404).send({error:'Not found'});
  // The picture is selected inside a json object so the database layer swaps its stored reference ("fbblob:…") back into the data URL; a text column (->>) comes back as the bare reference and is no picture.
  const row=(await pool.query(`select jsonb_build_object('image',coalesce(coalesce(published_data,data)->'renderings'->0->'image',coalesce(published_data,data)->'sketches'->0->'image')) pic from tech_packs where product_id=$1`,[id])).rows[0];
  const m=/^data:(image\/(?:png|jpeg|jpg|webp));base64,([a-z0-9+/=]+)$/i.exec(typeof row?.pic?.image==='string'?row.pic.image:'');if(!m)return reply.code(404).send({error:'No rendering'});
  return reply.header('cache-control','no-cache').type(m[1]).send(Buffer.from(m[2],'base64'));
});
// Photo-start follow-ups. Someone who uploads a screenshot and then does nothing (no edits, no submit, no message) gets one
// nudge email with their draft link after FOLLOWUP_AFTER_HOURS (default 3), and the work console gets a notice so Future Basics
// can reach out personally. Two days later, if still idle, the console gets a second "still idle" notice (no second email).
const followupAfterHours=Number(process.env.FOLLOWUP_AFTER_HOURS||3),followupStaleAfterHours=Number(process.env.FOLLOWUP_STALE_AFTER_HOURS||48);
const IDLE_PHOTO_DRAFTS_SQL=`from tech_packs tp join products p on p.id=tp.product_id join clients c on c.id=tp.client_id left join projects pr on pr.id=p.project_id
  where tp.source='photo' and tp.initiated_by='client' and tp.status='draft' and tp.published_at is null and c.archived_at is null
  and tp.updated_at=tp.created_at
  and not exists(select 1 from project_messages m where m.project_id=p.project_id and m.author_role='client' and m.created_at>tp.created_at)`;
async function runPhotoFollowups({hours=followupAfterHours,staleHours=followupStaleAfterHours}={}){
  const due=(await pool.query(`select tp.id,tp.product_id,tp.created_at,p.title,p.project_id,c.id client_id,c.name client_name,c.contact_name,coalesce(nullif(c.contact_email,''),c.allowed_emails[1]) email
    ${IDLE_PHOTO_DRAFTS_SQL} and tp.followup_sent_at is null and tp.created_at<now()-make_interval(mins=>$1)`,[Math.round(hours*60)])).rows;
  let sent=0;
  for(const d of due){
    const link=`${clientHubUrl}/tech-packs/${d.product_id}`,first=(d.contact_name||'').split(' ')[0];
    const hoursAgo=Math.max(1,Math.round((Date.now()-new Date(d.created_at))/36e5));
    let emailed=false;
    if(d.email){emailed=await sendHubEmail({to:d.email,subject:`Your ${d.title} tech pack is waiting`,html:hubEmailShell('Still thinking about it?',
      `<p>Hi${first?' '+emailEscape(first):''},</p><p>You uploaded a photo for <strong>${emailEscape(d.title)}</strong> about ${hoursAgo} hour${hoursAgo===1?'':'s'} ago and your draft is saved. Two easy ways forward:</p>
       <ol><li><strong>Open the draft</strong> and add a line or two — what you want made, how many, anything to match or change.</li><li><strong>Or just reply to this email</strong> with that, and we will build the tech pack for you.</li></ol>${hubButton(link,'Open your tech pack')}
       <p style="color:#717177;font-size:13px">Sign in with this email address — we send a six-digit code, no password. Not you, or changed your mind? Ignore this and nothing else happens.</p>`)}).catch(e=>{app.log.warn({err:e.message,techPackId:d.id},'followup email failed');return false})}
    await pool.query(`update tech_packs set followup_sent_at=now() where id=$1`,[d.id]);
    await pool.query(`insert into notifications(client_id,type,title,entity_type,entity_id) values($1,'tech-pack-followup',$2,'product',$3)`,
      [d.client_id,`Follow up: ${d.client_name} uploaded a photo for ${d.title} ${hoursAgo}h ago and has not touched it since${emailed?' — nudge emailed':' — no email on file'}`,d.product_id]);
    await pool.query(`insert into activities(client_id,product_id,type,summary,metadata) values($1,$2,'tech-pack',$3,$4)`,[d.client_id,d.product_id,`Follow-up ${emailed?'emailed to '+d.email:'logged (no email)'} — photo draft idle for ${hoursAgo}h`,{techPackId:d.id,emailed}]);
    sent++;
  }
  const stale=(await pool.query(`select tp.id,tp.product_id,p.title,c.id client_id,c.name client_name ${IDLE_PHOTO_DRAFTS_SQL}
    and tp.followup_sent_at is not null and tp.followup_stale_notified_at is null and tp.followup_sent_at<now()-make_interval(mins=>$1)`,[Math.round(staleHours*60)])).rows;
  for(const d of stale){
    await pool.query(`update tech_packs set followup_stale_notified_at=now() where id=$1`,[d.id]);
    await pool.query(`insert into notifications(client_id,type,title,entity_type,entity_id) values($1,'tech-pack-followup',$2,'product',$3)`,[d.client_id,`Still idle: ${d.client_name}'s photo draft for ${d.title} — no response to the nudge; worth a personal note?`,d.product_id]);
  }
  return {sent,stale:stale.length};
}
app.post('/v1/admin/followups/run',{preHandler:[authenticate,adminOnly]},async(req)=>{
  const override=process.env.DEV_BYPASS_AUTH==='true'?{hours:Number(req.body?.hours??followupAfterHours),staleHours:Number(req.body?.staleHours??followupStaleAfterHours)}:{};
  return runPhotoFollowups(override);
});
// Follow-up sequence for self-serve clients (copy and timing in nurture.js). Free track: day 1/3/6/10/16 after the first
// photo pack until they convert. Paid track: next steps after the first paid pack, membership after the second.
// Nothing is backfilled: only clients whose first photo pack (or payment) comes after the sweep first ran are emailed.
// Each step is claimed in nurture_sends before sending, so two instances never send the same email twice.
const nurtureSecret=process.env.UNSUBSCRIBE_SECRET||process.env.JWT_SECRET||'';
const nurtureAddress=process.env.MAILING_ADDRESS||'Future Basics · 1134 Sansom St, Suite 1912, Philadelphia, PA 19107';
const unsubscribeUrlFor=clientId=>`${clientHubUrl}/email/unsubscribe?c=${clientId}&t=${unsubscribeToken(clientId,nurtureSecret)}`;
const NURTURE_CONVERTED_SQL=`(exists(select 1 from tech_packs t where t.client_id=c.id and (t.paid_at is not null or t.submitted_at is not null))
  or exists(select 1 from quotes q join products p on p.id=q.product_id where p.client_id=c.id)
  or exists(select 1 from invoices i where i.client_id=c.id and i.status='paid')
  or exists(select 1 from project_messages m join projects pr on pr.id=m.project_id where pr.client_id=c.id and m.author_role='client')
  or coalesce(c.membership_active_until>now(),false) or c.tech_pack_comped)`;
const NURTURE_SENDS_SQL=`(select coalesce(json_agg(json_build_object('step',n.step,'status',n.status,'at',n.sent_at)),'[]'::json) from nurture_sends n where n.client_id=c.id)`;
async function sendNurtureStep(row,step,ctx){
  for(const k of step.skip)await pool.query(`insert into nurture_sends(client_id,step,status) values($1,$2,'skipped') on conflict do nothing`,[row.id,k]);
  const claimed=(await pool.query(`insert into nurture_sends(client_id,step) values($1,$2) on conflict do nothing returning step`,[row.id,step.key])).rowCount===1;
  if(!claimed)return false;
  const unsubscribeUrl=unsubscribeUrlFor(row.id),mail=nurtureEmail(step.key,ctx),footer=marketingFooter({unsubscribeUrl,address:nurtureAddress});
  const html=mail.plain?`<div style="font-family:Arial,Helvetica,sans-serif;color:#141416;max-width:640px;line-height:1.5">${mail.html}${footer}</div>`:hubEmailShell(mail.title,mail.html+footer);
  const ok=await sendHubEmail({to:row.email,subject:mail.subject,html,from:mail.plain?process.env.NURTURE_FROM_EMAIL||undefined:undefined,replyTo:process.env.NURTURE_REPLY_TO||undefined,
    headers:{'List-Unsubscribe':`<${unsubscribeUrl}>`,'List-Unsubscribe-Post':'List-Unsubscribe=One-Click'}}).catch(e=>{app.log.warn({err:e.message,clientId:row.id,step:step.key},'follow-up email failed');return false});
  if(!ok){await pool.query(`update nurture_sends set status='failed' where client_id=$1 and step=$2`,[row.id,step.key]);return false}
  await pool.query(`insert into activities(client_id,product_id,type,summary,metadata) values($1,$2,'email',$3,$4)`,[row.id,row.product_id||null,`Follow-up email sent (${step.key}): ${mail.subject}`,{step:step.key,to:row.email}]);
  return true;
}
async function runNurture({now=new Date()}={}){
  if(!nurtureSecret){app.log.warn('UNSUBSCRIBE_SECRET/JWT_SECRET missing; follow-up sequence not sent');return {sent:0}}
  let started=(await getSetting('nurtureStartedAt'))?.at;
  if(!started){started=now.toISOString();await setSetting('nurtureStartedAt',{at:started});return {sent:0,started}}
  const caseStudies=parseCaseStudies(process.env.NURTURE_CASE_STUDIES),packDollars=(TECH_PACK_PRICE_CENTS/100).toFixed(0),signer=process.env.NURTURE_SIGNER||'Kyle';
  const base=r=>({first:(r.contact_name||'').split(' ')[0],productTitle:r.product_title,packLink:`${clientHubUrl}/tech-packs/${r.product_id}`,startLink:`${clientHubUrl}/start`,packDollars,membershipUrl:MEMBERSHIP_URL,signer});
  let sent=0;
  const free=(await pool.query(`select c.id,c.contact_name,coalesce(nullif(c.contact_email,''),c.allowed_emails[1]) email,a.anchor_at,f.product_id,f.product_title,${NURTURE_SENDS_SQL} sends,${NURTURE_CONVERTED_SQL} converted
    from (select client_id,min(created_at) anchor_at from tech_packs where source='photo' and initiated_by='client' group by client_id) a
    join clients c on c.id=a.client_id
    cross join lateral (select p.id product_id,p.title product_title from tech_packs tp join products p on p.id=tp.product_id where tp.client_id=c.id and tp.source='photo' and tp.initiated_by='client' order by tp.created_at limit 1) f
    where a.anchor_at>=$1 and a.anchor_at>now()-interval '30 days' and c.archived_at is null and c.status='active' and c.marketing_opt_out_at is null`,[started])).rows;
  for(const r of free){
    if(!r.email)continue;
    const step=nextFreeStep({anchorAt:r.anchor_at,sends:r.sends,now,converted:r.converted});
    if(step&&await sendNurtureStep(r,step,{...base(r),caseStudy:pickCaseStudy(r.product_title,caseStudies)}))sent++;
  }
  const paid=(await pool.query(`select c.id,c.contact_name,coalesce(nullif(c.contact_email,''),c.allowed_emails[1]) email,pp.first_paid,pp.second_paid,coalesce(c.membership_active_until>now(),false) member,
      lp.product_id,lp.product_title,${NURTURE_SENDS_SQL} sends
    from clients c
    cross join lateral (select min(paid_at) first_paid,(array_agg(paid_at order by paid_at))[2] second_paid from tech_packs where client_id=c.id and paid_at is not null) pp
    cross join lateral (select p.id product_id,p.title product_title from tech_packs tp join products p on p.id=tp.product_id where tp.client_id=c.id and tp.paid_at is not null order by tp.paid_at desc limit 1) lp
    where pp.first_paid>=$1 and coalesce(pp.second_paid,pp.first_paid)>now()-interval '30 days' and c.archived_at is null and c.status='active' and c.marketing_opt_out_at is null`,[started])).rows;
  for(const r of paid){
    if(!r.email)continue;
    const step=nextPaidStep({firstPaidAt:r.first_paid,secondPaidAt:r.second_paid,member:r.member,sends:r.sends,now});
    if(step&&await sendNurtureStep(r,step,base(r)))sent++;
  }
  return {sent,started};
}
app.post('/v1/admin/nurture/run',{preHandler:[authenticate,adminOnly]},async()=>runNurture());
// Unsubscribe from the follow-up sequence. GET shows a confirm button (link scanners prefetch GETs); POST opts out, and
// also answers mail clients' one-click unsubscribe (List-Unsubscribe-Post). Sign-in codes and approvals still send.
app.addContentTypeParser('application/x-www-form-urlencoded',{parseAs:'string'},(_req,body,done)=>done(null,Object.fromEntries(new URLSearchParams(body))));
const unsubscribePage=(title,body)=>`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} · Future Basics</title></head><body style="font-family:Arial,Helvetica,sans-serif;color:#141416;max-width:520px;margin:64px auto;padding:0 20px;line-height:1.5"><p style="font-size:11px;letter-spacing:.16em;text-transform:uppercase;color:#717177">Future Basics</p><h1 style="font-size:24px">${title}</h1>${body}</body></html>`;
app.get('/email/unsubscribe',async(req,reply)=>{
  const {c,t}=req.query||{};reply.type('text/html').header('cache-control','no-store');
  if(!/^[0-9a-f-]{36}$/i.test(String(c||''))||!nurtureSecret||!validUnsubscribeToken(c,t,nurtureSecret))return reply.code(400).send(unsubscribePage('Link not recognised','<p>This unsubscribe link is incomplete. Reply to any of our emails and we will take you off the list.</p>'));
  return unsubscribePage('Unsubscribe',`<p>Stop the follow-up emails about your tech pack? You will still get sign-in codes and anything you ask us for.</p><form method="post" action="/email/unsubscribe?c=${encodeURIComponent(c)}&amp;t=${encodeURIComponent(t)}"><button type="submit" style="padding:14px 22px;border-radius:999px;border:0;background:#141416;color:#fff;font-weight:600;font-size:15px;cursor:pointer">Unsubscribe</button></form>`);
});
app.post('/email/unsubscribe',async(req,reply)=>{
  const {c,t}=req.query||{};reply.type('text/html').header('cache-control','no-store');
  if(!/^[0-9a-f-]{36}$/i.test(String(c||''))||!nurtureSecret||!validUnsubscribeToken(c,t,nurtureSecret))return reply.code(400).send(unsubscribePage('Link not recognised','<p>This unsubscribe link is incomplete. Reply to any of our emails and we will take you off the list.</p>'));
  const r=(await pool.query(`update clients set marketing_opt_out_at=coalesce(marketing_opt_out_at,now()) where id=$1 returning id`,[c])).rows[0];
  if(r)await pool.query(`insert into activities(client_id,type,summary) values($1,'email','Unsubscribed from follow-up emails')`,[c]).catch(()=>{});
  return unsubscribePage('You are unsubscribed','<p>No more follow-up emails. Your tech packs are still in your room whenever you want them.</p>');
});
// Client-initiated tech packs. A client starts a product and its draft pack from their project, fills it in, and submits it to
// Future Basics, who finish and publish v1. From there the normal chain runs: client approves → Future Basics signs → factory.
const escapeHtml=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function loadClientDraft(productId,clientId){
  return (await pool.query(`select tp.*,p.title,p.product_type,p.project_id,c.name client_name,c.slug client_slug,pr.name project_name
    from tech_packs tp join products p on p.id=tp.product_id join clients c on c.id=p.client_id left join projects pr on pr.id=p.project_id
    where tp.product_id=$1 and tp.client_id=$2 and tp.initiated_by='client' and tp.published_at is null
    and not exists(select 1 from projects ap where ap.id=p.project_id and (ap.archived_at is not null or ap.status in ('archive','archived')))`,[productId,clientId])).rows[0]||null;
}
const draftView=row=>({cutoutEnabled:cutoutEnabled(),product:{id:row.product_id,title:row.title,product_type:row.product_type,client_id:row.client_id,project_id:row.project_id,client_name:row.client_name,client_slug:row.client_slug,project_name:row.project_name},
  techPack:techPackPayload(row),completeness:techPackCompleteness(normalizeTechPack(row.data)),editable:row.status==='draft',clientHubUrl,pricing:row.ai_status==='locked'?techPackPricing():null});
// Creates the product, its milestones and a seeded client draft inside the caller's transaction. `sketches` lets a
// reference photo (a screenshot from Instagram or Pinterest, say) become the first view of the pack.
async function createClientDraft(db,{clientId,clientName,project,title,productType,description,userId,sketches=[],source='hub'}){
  const product=(await db.query(`insert into products(client_id,project_id,title,product_type,description_html,source_of_truth) values($1,$2,$3,$4,$5,'hub') returning *`,
    [clientId,project.id,title,productType||null,description?`<p>${escapeHtml(description)}</p>`:null])).rows[0];
  await db.query(`insert into milestones(product_id,name,status,sort_order) select $1,name,case when n=1 then 'current' else 'upcoming' end,n
    from(values(1,'Brief'),(2,'Concept'),(3,'Development'),(4,'Sample'),(5,'Approval'),(6,'Production'),(7,'Quality'),(8,'Delivery'))m(n,name)`,[product.id]);
  await applyFlow(db,product.id,'product-created',{owner:'client',actorId:userId||null});
  const seed=normalizeTechPack({...seedTechPack({product}),sketches});seed.style.designer=clientName;
  const pack=(await db.query(`insert into tech_packs(product_id,client_id,status,data,created_by,initiated_by,source) values($1,$2,'draft',$3,$4,'client',$5) returning *`,[product.id,clientId,seed,userId||null,source])).rows[0];
  await storeOriginals(db,{productId:product.id,userId:userId||null,images:sketches.map(x=>x.image).filter(Boolean)}); // what they sent, exactly as sent
  const how=source==='photo'?' from a photo':'';
  await db.query(`insert into activities(client_id,product_id,actor_id,type,summary,metadata) values($1,$2,$3,'tech-pack',$4,$5)`,
    [clientId,product.id,userId||null,`${clientName} started a tech pack for ${product.title}${how}`,{techPackId:pack.id,initiatedBy:'client',source}]);
  await db.query(`insert into notifications(client_id,type,title,entity_type,entity_id) values($1,'tech-pack',$2,'product',$3)`,[clientId,`${clientName} started a tech pack for ${product.title}${how} in ${project.name}`,product.id]);
  return {product,pack};
}
const issueClientToken=(user,client,email,extra={})=>new SignJWT({sub:user.id,clientId:client.id,client:client.slug,role:user.role,email,...extra})
  .setProtectedHeader({alg:'HS256'}).setIssuer('future-basics-client-hub').setIssuedAt().setExpirationTime('7d').sign(secret);
// Public, mobile-first entry point: a screenshot plus an email becomes a client room, a project and a tech pack draft with the
// photo as its first view. A brand-new email gets its own room and a session right away (the room holds only what they just sent);
// an email we already know gets a sign-in code instead, so nobody can walk into an existing room by typing its address.
// After a photo-start, the assistant reads the photo and writes the first draft of the pack. It only writes while the
// draft is still untouched by the client (updated_at = created_at), so a person who starts editing right away never has
// their work replaced; and it leaves updated_at alone, so the idle follow-up still sees an untouched draft.
// Reads the photo and writes the draft. Runs in the background after /start, from the recovery sweep, and on demand
// from the console or the client (re-run). Steps: locate the product and crop to it → draft → re-seed for the classified
// product type → merge with whatever the client has typed meanwhile (their edits win, nothing is discarded).
const AI_MAX_ATTEMPTS=3,AI_STALE_MINUTES=4;
// ---- Tech pack billing: the first photo draft is free; after that a pack is paid for singly, or covered by the studio
// membership, a paid sample deposit, or a comped room. Payment runs through Shopify (draft-order checkout for a single
// pack, the membership product's selling plan for the subscription). Billing is on when Shopify can take payment, or
// forced with TECH_PACK_BILLING=on for tests; off, every draft runs free as before.
const TECH_PACK_PRICE_CENTS=Number(process.env.TECH_PACK_PRICE_CENTS||4800),MEMBERSHIP_PRICE_CENTS=Number(process.env.MEMBERSHIP_PRICE_CENTS||10000);
const MEMBERSHIP_URL=process.env.MEMBERSHIP_CHECKOUT_URL||'',MEMBERSHIP_PRODUCT_ID=process.env.SHOPIFY_MEMBERSHIP_PRODUCT_ID||'',MEMBERSHIP_GRACE_DAYS=35;
const TECH_PACK_VARIANT_ID=process.env.SHOPIFY_TECH_PACK_VARIANT_ID||''; // optional fallback variant (generic image) when no per-pack variant can be made
// Small key/value settings kept in the database (things set up from the console rather than env).
const settingsCache=new Map();
async function getSetting(key){if(settingsCache.has(key))return settingsCache.get(key);const row=(await pool.query('select value from app_settings where key=$1',[key])).rows[0];const v=row?row.value:null;settingsCache.set(key,v);return v}
async function setSetting(key,value){await pool.query(`insert into app_settings(key,value,updated_at) values($1,$2,now()) on conflict(key) do update set value=excluded.value,updated_at=now()`,[key,JSON.stringify(value)]);settingsCache.set(key,value)}
// The hidden Shopify product behind the $48 checkout. Each pack gets its own variant carrying the client's photo, so the
// checkout line shows what they uploaded; the variant is removed once the order is paid.
const techPackProductId=async()=>process.env.SHOPIFY_TECH_PACK_PRODUCT_ID||(await getSetting('techPackProduct'))?.productId||'';
async function ensureTechPackProduct(){
  const existing=await getSetting('techPackProduct');if(existing?.productId)return {...existing,created:false};
  const product=requireNoUserErrors((await shopifyGraphql(PRODUCT_CREATE,{product:{title:'Tech pack from a photo',descriptionHtml:`<p>${TECH_PACK_INCLUDES}</p>`,productType:'Service',vendor:'Future Basics',status:'ACTIVE',tags:['fb-tech-pack','hub-service'],productOptions:[{name:'Pack',values:[{name:'Base'}]}]}})).productCreate).product;
  const baseVariantId=product.variants?.nodes?.[0]?.id||null;
  if(baseVariantId)requireNoUserErrors((await shopifyGraphql(VARIANTS_BULK_UPDATE,{productId:product.id,variants:[{id:baseVariantId,price:asMoney(TECH_PACK_PRICE_CENTS),inventoryPolicy:'CONTINUE',taxable:false,inventoryItem:{tracked:false,requiresShipping:false}}]})).productVariantsBulkUpdate);
  const value={productId:product.id,handle:product.handle,baseVariantId,createdAt:new Date().toISOString()};await setSetting('techPackProduct',value);
  return {...value,created:true};
}
async function packVariantFor(row){
  const productId=await techPackProductId();if(!productId)return null;
  try{
    const res=requireNoUserErrors((await shopifyGraphql(VARIANTS_BULK_CREATE,{productId,variants:[{optionValues:[{optionName:'Pack',name:`${String(row.title||'Tech pack').slice(0,60)} · ${String(row.id).slice(0,8)}`}],price:asMoney(TECH_PACK_PRICE_CENTS),inventoryPolicy:'CONTINUE',taxable:false,inventoryItem:{tracked:false,requiresShipping:false},mediaSrc:[renderingUrl(row.product_id)]}]})).productVariantsBulkCreate);
    return res.productVariants?.[0]?.id||null;
  }catch(e){app.log.warn({err:e.message,packId:row.id},'pack variant not created — custom line instead');return null}
}
async function dropPackVariant(row){
  const productId=await techPackProductId();if(!productId||!row.pay_variant_id)return;
  try{await shopifyGraphql(VARIANTS_BULK_DELETE,{productId,variantsIds:[row.pay_variant_id]})}catch(e){app.log.warn({err:e.message,packId:row.id},'pack variant not deleted')}
  await pool.query('update tech_packs set pay_variant_id=null where id=$1',[row.id]).catch(()=>{});
}
const TECH_PACK_INCLUDES='Assistant draft from your photo (callouts pinned on the image, points of measure, materials & construction, colourways) · Future Basics review and v1 publish · factory export in Chinese (Simplified or Traditional), Spanish, Portuguese or Italian · yours to edit any time';
// The payment gate: switched from the work console (stored in app_settings), otherwise automatic: on when Shopify can take
// payment, or forced either way with TECH_PACK_BILLING=on|off. Read on every request, so a switch takes effect at once.
let billingMode=null; // 'on' | 'off' | null (automatic)
const billingAuto=()=>process.env.TECH_PACK_BILLING==='on'||(process.env.TECH_PACK_BILLING!=='off'&&shopifyConfigured());
const billingOn=()=>billingMode==='on'?true:billingMode==='off'?false:billingAuto();
const techPackPricing=()=>({single:{amountCents:TECH_PACK_PRICE_CENTS,currency:'USD'},membership:MEMBERSHIP_URL?{amountCents:MEMBERSHIP_PRICE_CENTS,currency:'USD',period:'month',url:MEMBERSHIP_URL}:null});
// A membership is current when a paid membership order (first purchase or renewal) is less than 35 days old. Checked
// against Shopify at most hourly per client; the result is cached on the client row.
// A self-serve room has no Shopify customer until the person buys something. Link it by the room's exact email so a membership bought on the storefront is recognised; the id is written only when the room has none, so a hand-set link is never replaced.
async function linkShopifyCustomer(client,knownId=null,q=pool){
  if(!client)return null;if(client.shopify_customer_id)return client.shopify_customer_id;if(!shopifyConfigured())return null;
  let id=knownId||null;
  if(!id){const emails=[client.contact_email,...(client.allowed_emails||[])].map(e=>String(e||'').trim().toLowerCase()).filter(Boolean);
    for(const email of [...new Set(emails)].slice(0,5)){try{const data=await shopifyGraphql(CUSTOMER_BY_EMAIL_QUERY,{query:`email:${JSON.stringify(email)}`});const hit=exactCustomerMatch(data?.customers?.nodes,[email]);if(hit){id=hit.id;break}}catch(e){app.log.warn({err:e.message,clientId:client.id},'customer lookup failed');break}}}
  if(!id)return null;
  const r=await q.query('update clients set shopify_customer_id=$2 where id=$1 and shopify_customer_id is null returning shopify_customer_id',[client.id,id]).catch(()=>({rows:[]}));
  client.shopify_customer_id=r.rows[0]?.shopify_customer_id||client.shopify_customer_id||id;return client.shopify_customer_id;
}
// `q` is the caller's connection: inside a transaction that already holds the client row, a write from the pool would wait on
// that row forever (the transaction cannot commit while it awaits the write) — the hang seen on /start in production.
async function membershipActive(client,q=pool){
  if(client.membership_active_until&&new Date(client.membership_active_until)>new Date())return true;
  if(!shopifyConfigured()||!(MEMBERSHIP_PRODUCT_ID||MEMBERSHIP_URL))return false;
  if(client.membership_checked_at&&new Date(client.membership_checked_at)>new Date(Date.now()-3600e3))return false;
  if(!client.shopify_customer_id&&!(await linkShopifyCustomer(client,null,q))){await q.query('update clients set membership_checked_at=now() where id=$1',[client.id]).catch(()=>{});return false}
  let until=null;
  try{
    const data=await shopifyGraphql(CUSTOMER_MEMBERSHIP_QUERY,{id:client.shopify_customer_id,query:'financial_status:paid'});
    const isMembership=li=>(MEMBERSHIP_PRODUCT_ID&&li.product?.id===MEMBERSHIP_PRODUCT_ID)||/membership/i.test(`${li.title||''} ${li.sellingPlan?.name||''}`);
    const latest=(data?.customer?.orders?.nodes||[]).filter(o=>(o.lineItems?.nodes||[]).some(isMembership)).map(o=>new Date(o.createdAt)).sort((a,b)=>b-a)[0];
    if(latest)until=new Date(latest.getTime()+MEMBERSHIP_GRACE_DAYS*864e5);
  }catch(e){app.log.warn({err:e.message,clientId:client.id},'membership check failed')}
  await q.query('update clients set membership_checked_at=now(),membership_active_until=$2 where id=$1',[client.id,until]).catch(()=>{});
  return Boolean(until&&until>new Date());
}
// Why this client may run the assistant on this pack: 'free' (first photo draft, or billing off), 'comped', 'client'
// (a paid invoice in the room), 'member', 'lab' (the Design Lab is open on the room), or 'locked' (the pack must be paid for).
async function techPackEntitlement(clientId,packId,q=pool){
  if(!billingOn())return 'free';
  const client=(await q.query('select * from clients where id=$1',[clientId])).rows[0];if(!client)return 'free'; // a room being created in this very transaction: its first pack
  if(client.tech_pack_comped)return 'comped';
  if(await labAccess.packsIncluded(client.id,q))return 'lab'; // the Design Lab as this room has it includes tech packs (a paid period, or the plan that does)
  // a failed read does not use up the free pack — the client is asked for a better photo, not for money
  const prior=(await q.query(`select count(*)::int n from tech_packs where client_id=$1 and id<>$2 and (ai_status in ('pending','done','skipped') or paid_at is not null)`,[clientId,packId])).rows[0].n;
  if(prior===0)return 'free';
  if((await q.query(`select 1 from invoices where client_id=$1 and status='paid' limit 1`,[clientId])).rowCount)return 'client';
  if(await membershipActive(client,q))return 'member';
  return 'locked';
}
// Starts the assistant on a new photo draft when the client is entitled, otherwise parks the pack as 'locked' with the
// price list. Called inside the creating transaction; returns the ai state for the response.
async function gateNewPhotoDraft(db,{clientId,packId}){
  const ent=await techPackEntitlement(clientId,packId,db);
  if(ent==='locked'){await db.query(`update tech_packs set ai_status='locked' where id=$1`,[packId]);return {ai:'locked',billing:null}}
  await db.query(`update tech_packs set ai_status='pending',ai_started_at=now(),billing=$2 where id=$1`,[packId,ent]);
  return {ai:'pending',billing:ent};
}
// Shopify checkout for a single pack: one draft order per pack, reused on later clicks.
async function techPackCheckout(row,{email}){
  if(row.pay_invoice_url&&row.pay_draft_order_id){
    // reuse the open checkout — unless its total is not the pack price (an earlier bug priced custom lines at $0): then replace it
    let stale=false;
    if(shopifyConfigured()){try{const d=(await shopifyGraphql(DRAFT_ORDER_STATUS,{id:row.pay_draft_order_id})).draftOrder;
      stale=!d||(d.status!=='COMPLETED'&&Math.round(Number(d.totalPriceSet?.shopMoney?.amount||0)*100)<TECH_PACK_PRICE_CENTS);
      if(stale&&d){await shopifyGraphql(DRAFT_ORDER_DELETE,{input:{id:d.id}}).catch(e=>app.log.warn({err:e.message,packId:row.id},'stale draft order not deleted'));await dropPackVariant(row)}
    }catch(e){app.log.warn({err:e.message,packId:row.id},'draft order check failed')}}
    if(!stale)return {checkoutUrl:row.pay_invoice_url,draftOrderId:row.pay_draft_order_id};
    await pool.query(`update tech_packs set pay_draft_order_id=null,pay_invoice_url=null where id=$1`,[row.id]);
  }
  if(!shopifyConfigured()){
    if(process.env.DEV_BYPASS_AUTH==='true')return {checkoutUrl:null,dev:true};
    throw Object.assign(new Error('Payments are not set up yet — message Future Basics and we will unlock the pack for you'),{statusCode:503});
  }
  const client=(await pool.query('select shopify_customer_id,slug from clients where id=$1',[row.client_id])).rows[0];
  const money={amount:asMoney(TECH_PACK_PRICE_CENTS),currencyCode:'USD'};
  const customAttributes=[{key:'Product',value:String(row.title||'').slice(0,120)},{key:'What you get',value:TECH_PACK_INCLUDES},{key:'Tech pack',value:`${clientHubUrl}/tech-packs/${row.product_id}`}];
  const packVariant=await packVariantFor(row),variantId=packVariant||TECH_PACK_VARIANT_ID;
  const line=variantId?{variantId,quantity:1,priceOverride:money,customAttributes}
    :{title:`Tech pack from a photo — ${row.title}`.slice(0,255),quantity:1,requiresShipping:false,taxable:false,originalUnitPriceWithCurrency:money,customAttributes};
  if(packVariant)await pool.query('update tech_packs set pay_variant_id=$2 where id=$1',[row.id,packVariant]);
  const input={lineItems:[line],
    customerId:client?.shopify_customer_id||undefined,email:client?.shopify_customer_id?undefined:(email||undefined),
    note:`Future Basics — single tech pack · ${row.title}`,tags:['future-basics-client-hub','fb-tech-pack',`client-${String(client?.slug||'').toLowerCase().replace(/[^a-z0-9]+/g,'-')}`],visibleToCustomer:true};
  const draft=requireNoUserErrors((await shopifyGraphql(DRAFT_ORDER_CREATE,{input})).draftOrderCreate).draftOrder;
  const saved=(await pool.query(`update tech_packs set pay_draft_order_id=$2,pay_invoice_url=$3 where id=$1 and pay_draft_order_id is null returning pay_draft_order_id,pay_invoice_url`,[row.id,draft.id,draft.invoiceUrl])).rows[0];
  if(!saved){const cur=(await pool.query('select pay_draft_order_id,pay_invoice_url from tech_packs where id=$1',[row.id])).rows[0];return {checkoutUrl:cur.pay_invoice_url,draftOrderId:cur.pay_draft_order_id}} // a parallel click got there first
  return {checkoutUrl:draft.invoiceUrl,draftOrderId:draft.id};
}
// What the store says this client has spent in total. Runs after a payment is recorded and from the sync, so the number on the card is not
// waiting for someone to press a button.
async function refreshClientSpend(clientId){
  if(!shopifyConfigured())return false;
  const client=(await pool.query('select * from clients where id=$1',[clientId])).rows[0];if(!client)return false;
  if(!client.shopify_customer_id)await linkShopifyCustomer(client).catch(()=>{});
  if(!client.shopify_customer_id)return false;
  const customer=(await shopifyGraphql(CUSTOMER_SYNC_QUERY,{id:client.shopify_customer_id})).customer;if(!customer)return false;
  await pool.query(`update clients set total_spent_cents=$2,shopify_order_count=$3,shopify_currency=$4,shopify_synced_at=now() where id=$1`,[clientId,Math.round(Number(customer.amountSpent?.amount||0)*100),Number(customer.numberOfOrders||0),customer.amountSpent?.currencyCode||'USD']);
  return true;
}
const refreshSpendQuietly=clientId=>refreshClientSpend(clientId).catch(e=>app.log.warn({err:e.message,clientId},'client spend not refreshed'));

// Every few minutes: read the store's paid orders since the last run and keep the ledger complete. A tech pack payment is recognised by the address
// in its checkout, so the pack unlocks even if the customer closed the tab, changed email, or the pack is older than the locked-pack sweep looks.
const PAYMENT_SYNC_EVERY_MS=5*60*1000;
async function markPackPaidFromOrder(p,clientId){
  if(p.kind!=='tech-pack'||!p.productId||p.amountCents<TECH_PACK_PRICE_CENTS)return false;
  const row=(await pool.query(`select tp.*,pr.title from tech_packs tp join products pr on pr.id=tp.product_id where tp.product_id=$1 and tp.client_id=$2`,[p.productId,clientId])).rows[0];
  if(!row||row.paid_at)return false;
  await pool.query(`update tech_packs set paid_at=$2,pay_order_id=$3,billing='single' where id=$1 and paid_at is null`,[row.id,p.paidAt||new Date().toISOString(),p.orderId]);
  await pool.query(`insert into activities(client_id,product_id,type,summary,metadata) values($1,$2,'commerce',$3,$4)`,[clientId,row.product_id,`Tech pack paid — ${row.title} (${p.orderName||p.orderId}), found by the payment sync`,{techPackId:row.id,orderId:p.orderId,amountCents:p.amountCents}]).catch(()=>{});
  if(row.ai_status==='locked')await unlockTechPack({...row,paid_at:p.paidAt||new Date()}).catch(e=>app.log.warn({err:e.message,packId:row.id},'unlock after payment sync failed'));
  return true;
}
async function runPaymentSync(){
  if(!shopifyConfigured())return 0;
  if(!(await getSetting('paymentLedgerBackfillV1'))?.done){const n=await backfillTechPackPayments(pool,TECH_PACK_PRICE_CENTS);await setSetting('paymentLedgerBackfillV1',{done:true,at:new Date().toISOString(),rows:n})}
  const prev=(await getSetting('paymentSync'))||{},since=prev.cursor||new Date(Date.now()-90*86400e3).toISOString();
  const started=Date.now(),touched=new Set(),unmatched=[];let scanned=0,imported=0,unlocked=0,after=null,pages=0,cursor=since;
  try{
    do{
      const data=await shopifyGraphql(ORDERS_PAID_QUERY,{query:`financial_status:paid updated_at:>='${since}'`,after});
      const page=data?.orders;if(!page)throw new Error('Shopify did not return an orders list — the app may be missing the read_orders scope');
      for(const o of page.nodes||[]){
        scanned++;const p=paymentFromOrder(o,{membershipProductId:MEMBERSHIP_PRODUCT_ID});if(!p)continue;if(p.updatedAt&&p.updatedAt>cursor)cursor=p.updatedAt;
        const client=await clientForPayment(pool,p);
        if(!client){if(unmatched.length<10)unmatched.push({order:p.orderName||p.orderId,email:p.email,cents:p.amountCents,at:p.paidAt});continue}
        const pack=p.productId?(await pool.query('select id from tech_packs where product_id=$1',[p.productId])).rows[0]:null;
        const r=await recordPayment(pool,{clientId:client.id,productId:p.productId&&pack?p.productId:null,techPackId:pack?.id||null,kind:p.kind,title:p.title,amountCents:p.amountCents,currency:p.currency,orderId:p.orderId,orderName:p.orderName,paidAt:p.paidAt,source:'sync'});
        if(r.inserted||r.changed){imported++;touched.add(client.id)}
        if(await markPackPaidFromOrder(p,client.id)){unlocked++;touched.add(client.id)}
        if(p.kind==='design-lab'||p.kind==='design-lab-ai'){try{if(await labAccess.fromOrder(p,client.id))touched.add(client.id)}catch(e){app.log.warn({err:e.message,order:p.orderId},'design lab payment not applied')}}
      }
      after=page.pageInfo?.hasNextPage?page.pageInfo.endCursor:null;pages++;
    }while(after&&pages<10);
    await setSetting('paymentSync',{...prev,cursor,lastRunAt:new Date().toISOString(),lastOkAt:new Date().toISOString(),lastError:null,lastMs:Date.now()-started,scanned,imported,unlocked,unmatched,runs:(prev.runs||0)+1});
  }catch(e){
    await setSetting('paymentSync',{...prev,lastRunAt:new Date().toISOString(),lastError:String(e.message||e).slice(0,300),lastMs:Date.now()-started,runs:(prev.runs||0)+1}).catch(()=>{});
    throw e;
  }
  // clients with payments whose store spend has not been refreshed for a day (a few per run), so the card never drifts for long
  const stale=(await pool.query(`select c.id from clients c where exists(select 1 from payments p where p.client_id=c.id) and (c.shopify_synced_at is null or c.shopify_synced_at<now()-interval '1 day') limit 5`)).rows;
  for(const r of stale)touched.add(r.id);
  for(const id of touched)await refreshSpendQuietly(id);
  if(imported||unlocked)app.log.info({scanned,imported,unlocked},'payment sync');
  return imported+unlocked;
}
async function paymentStats(){
  const r=(await pool.query(`select (select count(*)::int from payments) count,(select coalesce(sum(amount_cents),0)::bigint from payments) total_cents,
    (select count(*)::int from payments where paid_at>now()-interval '24 hours') last_day,
    (select count(*)::int from tech_packs where paid_at is not null and ai_status='locked') paid_but_locked,
    (select count(*)::int from clients c where c.slug<>'future-basics' and exists(select 1 from payments p where p.client_id=c.id) and c.shopify_customer_id is null) unlinked_payers,
    (select max(shopify_synced_at) from clients) last_spend_refresh`)).rows[0];
  return {count:r.count,totalCents:Number(r.total_cents),lastDay:r.last_day,paidButLocked:r.paid_but_locked,unlinkedPayers:r.unlinked_payers,lastSpendRefresh:r.last_spend_refresh};
}
app.post('/v1/admin/payments/sync',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  if(!shopifyConfigured())return reply.code(503).send({error:'Shopify is not connected'});
  try{const n=await runPaymentSync();const st=await getSetting('paymentSync');return {ok:true,changed:n,state:st}}
  catch(e){return reply.code(502).send({error:`The payment sync failed: ${e.message}`})}
});
// Has the single-pack draft order been paid? Marks the pack paid and returns true.
async function techPackPaymentLanded(row){
  if(row.paid_at)return true;
  if(!row.pay_draft_order_id||!shopifyConfigured())return false;
  const order=await pollDraftOrderPaid(row.pay_draft_order_id);
  if(!order||!/^PAID$/i.test(order.displayFinancialStatus||''))return false;
  if(Math.round(Number(order.totalPriceSet?.shopMoney?.amount||0)*100)<TECH_PACK_PRICE_CENTS){app.log.warn({packId:row.id,orderId:order.id,total:order.totalPriceSet?.shopMoney?.amount},'tech pack order paid below price — not unlocking');return false}
  await pool.query(`update tech_packs set paid_at=now(),pay_order_id=$2,billing='single' where id=$1 and paid_at is null`,[row.id,order.id]);
  // best effort: link the room to the store customer on the order. Needs read_customers; without it the pack still unlocks.
  try{const cust=(await shopifyGraphql(ORDER_CUSTOMER_QUERY,{id:order.id}))?.order?.customer;
    if(cust?.id){const c=(await pool.query('select * from clients where id=$1',[row.client_id])).rows[0];if(c)await linkShopifyCustomer(c,cust.id)}}
  catch(e){app.log.info({err:e.message,packId:row.id},'order customer not linked')}
  await recordPayment(pool,{clientId:row.client_id,productId:row.product_id,techPackId:row.id,kind:'tech-pack',title:`Tech pack · ${row.title}`,amountCents:Math.round(Number(order.totalPriceSet?.shopMoney?.amount||0)*100)||TECH_PACK_PRICE_CENTS,currency:order.totalPriceSet?.shopMoney?.currencyCode||'USD',orderId:order.id,orderName:order.name||'',paidAt:new Date().toISOString(),source:'unlock'}).catch(e=>app.log.warn({err:e.message,packId:row.id},'payment not added to the ledger'));
  refreshSpendQuietly(row.client_id);
  await dropPackVariant(row);
  await pool.query(`insert into activities(client_id,product_id,type,summary,metadata) values($1,$2,'commerce',$3,$4)`,[row.client_id,row.product_id,`Tech pack paid — ${row.title} (${order.name||order.id})`,{techPackId:row.id,orderId:order.id,amountCents:TECH_PACK_PRICE_CENTS}]).catch(()=>{});
  return true;
}
// Unlocks a locked pack when it has been paid for or the client has become entitled; starts the assistant. Returns the ai state.
async function unlockTechPack(row){
  if(row.ai_status!=='locked')return row.ai_status||null;
  let billing=await techPackEntitlement(row.client_id,row.id);
  if(billing==='locked'&&await techPackPaymentLanded(row))billing='single';
  if(billing==='locked')return 'locked';
  const won=(await pool.query(`update tech_packs set billing=$2,ai_status='pending',ai_error=null where id=$1 and ai_status='locked' returning id`,[row.id,billing])).rowCount===1;
  if(won)setImmediate(()=>enrichPhotoDraft(row.id,{force:true}).catch(e=>app.log.warn({err:e.message},'unlocked run failed')));
  return 'pending';
}
// Packs parked waiting for payment start now: used when someone is given free access or the gate is switched off.
async function unlockWaitingPacks(clientId=null){
  const rows=(await pool.query(`select tp.*,p.title from tech_packs tp join products p on p.id=tp.product_id where tp.ai_status='locked' and tp.status='draft' and ($1::uuid is null or tp.client_id=$1) order by tp.created_at limit 100`,[clientId])).rows;
  let n=0;for(const r of rows){try{if(await unlockTechPack(r)==='pending')n++}catch(e){app.log.warn({err:e.message,packId:r.id},'unlock waiting pack failed')}}
  return n;
}
async function billingSummary(){
  const counts=(await pool.query(`select (select count(*)::int from clients where tech_pack_comped and archived_at is null) comped_clients,(select count(*)::int from tech_packs where ai_status='locked' and status='draft') waiting_packs`)).rows[0];
  return {mode:billingMode||'auto',effective:billingOn(),automatic:billingAuto(),shopifyConnected:shopifyConfigured(),priceCents:TECH_PACK_PRICE_CENTS,compedClients:counts.comped_clients,waitingPacks:counts.waiting_packs};
}
// Whether factories get buttons on their links (acknowledge, quote, countersign, sample sent) or read the pack and write in Messages while
// Future Basics records those for them (the default)
app.get('/v1/admin/factory-actions',{preHandler:[authenticate,adminOnly]},async()=>({on:factoryActionsOn()}));
app.put('/v1/admin/factory-actions',{preHandler:[authenticate,adminOnly]},async(req)=>{const on=Boolean(req.body?.on);await setSetting('factoryActions',{on,by:req.auth.sub,at:new Date().toISOString()});setFactoryActions(on);return {on}});
app.get('/v1/admin/tech-pack-billing',{preHandler:[authenticate,adminOnly]},async()=>billingSummary());
app.put('/v1/admin/tech-pack-billing',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const mode=req.body?.mode;if(!['on','off','auto'].includes(mode))return reply.code(400).send({error:'mode must be on, off or auto'});
  await setSetting('techPackBilling',{mode,by:req.auth.sub,at:new Date().toISOString()});billingMode=mode==='auto'?null:mode;
  await pool.query(`insert into activities(client_id,actor_id,type,summary,metadata) select c.id,$1,'tech-pack',$2,$3 from clients c where c.slug='future-basics' limit 1`,[req.auth.sub,`Tech pack payment gate set to ${mode}`,{mode}]).catch(()=>{});
  // Free for everyone: whatever was waiting for payment starts now. The switch answers at once; the packs start in the background.
  const summary=await billingSummary(),starting=billingOn()?0:summary.waitingPacks;
  if(starting)setImmediate(()=>unlockWaitingPacks().catch(e=>app.log.warn({err:e.message},'unlock after gate off failed')));
  return {...summary,starting};
});
// Every few minutes: locked packs with a checkout started in the last two weeks are checked for payment, so a client
// who paid and closed the tab still gets their draft.
async function runPaymentSweep(){
  const rows=(await pool.query(`select tp.*,p.title from tech_packs tp join products p on p.id=tp.product_id where tp.ai_status='locked' and tp.status='draft' and tp.created_at>now()-interval '14 days' order by tp.created_at desc limit 50`)).rows;
  let n=0;for(const r of rows){try{if(await unlockTechPack(r)==='pending')n++}catch(e){app.log.warn({err:e.message,packId:r.id},'locked pack sweep failed')}}
  if(n)app.log.info({unlocked:n},'locked pack sweep');
  return n;
}
const aiUserMessage=e=>e?.userFacing?e.message:'';
// The words a product carries without a photo: its description and brief. Empty when neither says anything.
async function productBriefText(productId,descriptionHtml=''){
  const b=(await pool.query('select * from product_briefs where product_id=$1',[productId])).rows[0];
  const parts=[String(descriptionHtml||'').replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim()];
  if(b)parts.push(...[['Objective',b.objective],['Audience',b.audience],['Target quantity',b.target_quantity],['Target budget',b.target_budget_cents?`$${(b.target_budget_cents/100).toFixed(0)}`:''],['Delivery',b.delivery_date],['Decoration',b.decoration],['Packaging',b.packaging],['Fulfilment',b.fulfillment],['Notes',b.notes]].filter(([,v])=>v!=null&&String(v).trim()).map(([k,v])=>`${k}: ${String(v).trim()}`));
  return parts.filter(Boolean).join('\n').slice(0,6000);
}
// Every product gets a tech pack and a first draft without anyone pressing a button: from reference photos when the
// console gives them, from the linked Shopify image, or from the brief alone. Never re-drafts a pack the assistant
// already worked on, and never touches a client's own draft.
async function autoDraftProduct(product,{photos=[],actorId=null,reason='created'}={}){
  if(!aiEnabled())return {ai:'off'};
  let pack=(await pool.query('select * from tech_packs where product_id=$1',[product.id])).rows[0];
  if(pack&&(pack.ai_status||pack.initiated_by==='client'||pack.published_at))return {ai:'kept',techPackId:pack.id};
  let data=pack?normalizeTechPack(pack.data):null;
  const hasImage=data?.sketches.some(s=>s.image);
  let images=photos.filter(x=>isInlineImage(x)).slice(0,4);
  if(!hasImage&&!images.length&&product.shopify_image_url){const buf=await productImageBuffer(product.shopify_image_url);if(buf){try{const jpg=await sharp(buf).rotate().resize({width:1600,height:1600,fit:'inside',withoutEnlargement:true}).jpeg({quality:86}).toBuffer();images=[`data:image/jpeg;base64,${jpg.toString('base64')}`]}catch{}}}
  const briefText=await productBriefText(product.id,product.description_html);
  if(!hasImage&&!images.length&&!briefText)return {ai:'nothing-to-draft-from',techPackId:pack?.id||null};
  const sketches=images.map((image,i)=>({id:`photo-${Date.now().toString(36)}-${i+1}`,view:i===0?'front':'detail',label:i===0?'Reference photo':`Reference photo ${i+1}`,image,garmentWidthIn:null,callouts:[]}));
  if(!pack){
    const seed=normalizeTechPack({...seedTechPack({product}),sketches});
    pack=(await pool.query(`insert into tech_packs(product_id,client_id,status,data,created_by,initiated_by,source,billing) values($1,$2,'draft',$3,$4,'brand',$5,'admin') returning *`,[product.id,product.client_id,seed,actorId,images.length?'photo':'brief'])).rows[0];
  }else if(!hasImage&&sketches.length){
    data.sketches=[...sketches,...data.sketches].slice(0,12);
    pack=(await pool.query(`update tech_packs set data=$2,billing=coalesce(billing,'admin'),updated_at=now() where id=$1 returning *`,[pack.id,data])).rows[0];
  }else if(!pack.billing)await pool.query(`update tech_packs set billing='admin' where id=$1`,[pack.id]);
  await pool.query(`insert into activities(client_id,product_id,actor_id,type,summary,metadata) values($1,$2,$3,'tech-pack',$4,$5)`,
    [product.client_id,product.id,actorId,`Assistant drafting the tech pack for ${product.title} from ${images.length||hasImage?'the photo':'the brief'}`,{techPackId:pack.id,auto:true,reason}]).catch(()=>{});
  await startAiRun(pack);
  return {ai:'pending',techPackId:pack.id,from:images.length||hasImage?'photo':'brief'};
}
// A file made or kept for a product: one asset (a versioned file in the product's folder), written to disk. role says whose file it is: the client's own
// upload ('client', listed under Your uploads) or something we made for them ('admin', listed under Design files).
const artSlug=t=>String(t||'art').normalize('NFKD').replace(/[^\w.\- ]+/g,'').trim().replace(/\s+/g,'-').slice(0,60)||'art';
async function saveAssetFile(db,{productId,name,kind,buf,filename,mime,notes=null,userId=null,role='admin'}){
  const storageName=`${randomBytes(18).toString('hex')}-${cleanName(filename)}`,path=join(uploadDir,storageName);
  await writeFile(path,buf,{flag:'wx'});
  try{
    const asset=(await db.query(`insert into assets(product_id,name,kind,visibility) values($1,$2,$3,'client') on conflict(product_id,name) do update set updated_at=now() returning id`,[productId,name,kind])).rows[0];
    const version=(await db.query('update assets set current_version=current_version+1,updated_at=now() where id=$1 returning current_version',[asset.id])).rows[0].current_version;
    return (await db.query(`insert into asset_versions(asset_id,uploader_id,version,original_name,storage_name,mime_type,size_bytes,notes,uploader_role) values($1,$2,$3,$4,$5,$6,$7,$8,$9) returning *`,
      [asset.id,userId,version,cleanName(filename),storageName,mime,buf.length,notes,role])).rows[0];
  }catch(e){await unlink(path).catch(()=>{});throw e}
}
// What the client sent is kept exactly as sent, as its own file in the product's folder, whatever the assistant later crops or cleans. (Inside the caller's transaction:
// a savepoint means a failure here never takes the new product down with it.)
async function storeOriginals(db,{productId,userId,images}){
  let i=0;for(const image of images){
    const d=parseImage(image);i++;if(!d)continue;
    try{
      await db.query('savepoint originals');
      await saveAssetFile(db,{productId,name:i===1?'Your upload':`Your upload ${i}`,kind:'upload',buf:d.buf,filename:`your-upload${i===1?'':'-'+i}.${d.type==='jpeg'?'jpg':d.type}`,mime:`image/${d.type}`,notes:'Exactly as you sent it',userId,role:'client'});
      await db.query('release savepoint originals');
    }catch(e){await db.query('rollback to savepoint originals').catch(()=>{});app.log.warn({err:e.message,productId},'original upload not filed')}
  }
}
// A graphic goes into the pack as artwork (the client's own file for a graphic-only upload; a crop for a graphic found on a product). It is not a sketch of the product.
function withArtwork(pack,{image,name,source,clearSketch=false}){
  const p=structuredClone(pack);
  if(clearSketch)p.sketches=p.sketches.map(s=>s.image===image?{...s,image:'',label:'Front view — concept render to follow'}:s);
  if(!p.artwork.some(a=>a.image===image))p.artwork=[{id:`art-${Date.now().toString(36)}${Math.random().toString(36).slice(2,5)}`,name,image,source,note:'',pantones:[],placements:[]},...p.artwork].slice(0,12);
  return normalizeTechPack(p);
}
const withClientUpload=(pack,image)=>withArtwork(pack,{image,name:'Your upload',source:'upload',clearSketch:true});
// The art files made from a graphic: a clean copy on a transparent background (a design file in the folder), the inks matched to Pantone C chips, and whether it is big
// enough to print. Written back into the pack's artwork entry so the Art tab shows it. Never alters the graphic itself; never fails the draft.
async function deriveArt(packId,productId,items){
  for(const it of items){
    try{
      const cleaned=await cleanArt(it.image),cols=await artColours(cleaned.png),pc=printCheck({widthPx:cleaned.width,heightPx:cleaned.height});
      if(cleaned.changed)await saveAssetFile(pool,{productId,name:`Art file · ${it.name}`,kind:'artwork',buf:cleaned.png,filename:`${artSlug(it.name)}-clean.png`,mime:'image/png',notes:`Background removed (${cleaned.background}) and trimmed. Made from your upload, which is unchanged.`});
      const note=it.source==='cropped'?`Cropped from your photo as a starting point, so it is small and may be skewed. ${pc.message} Replace it with the real art file for production.`
        :`Kept exactly as you sent it. ${pc.message}${cleaned.changed?' A clean copy on a transparent background is in your files.':''}`;
      const db=await pool.connect();
      try{
        await db.query('begin');
        const live=(await db.query('select data from tech_packs where id=$1 for update',[packId])).rows[0];if(!live){await db.query('rollback');continue}
        const pack=normalizeTechPack(live.data),a=pack.artwork.find(x=>x.image===it.image);
        if(!a){await db.query('rollback');continue}
        a.note=note;a.source=it.source;if(cleaned.changed&&cleaned.png.length<1_500_000)a.clear=`data:image/png;base64,${cleaned.png.toString('base64')}`;if(!a.pantones.length)a.pantones=cols.map(({hex,name,code})=>({hex,name,code}));
        await db.query('update tech_packs set data=$2 where id=$1',[packId,normalizeTechPack(pack)]); // updated_at stays: it marks a person's last edit
        await db.query('commit');
      }catch(e){await db.query('rollback').catch(()=>{});throw e}finally{db.release()}
    }catch(e){app.log.warn({err:e.message,packId},'art files not derived')}
  }
}
// A concept render of the product the client described, with their own graphic placed on it. The render becomes the front view (so the callouts, the check and the
// hero start from something), and the graphic sits on it as a placement the client and staff can drag and size. The graphic itself is never redrawn.
async function addConceptRender(packId,{artwork,title,category,description}){
  const first=(await pool.query('select data from tech_packs where id=$1',[packId])).rows[0];if(!first)return {front:false};
  const seen=normalizeTechPack(first.data).renderings;
  const have=seen.find(r=>/^concept-/.test(r.id)&&/placed on it/.test(r.note)); // an earlier render drew the lettering itself: it is replaced
  const old=seen.find(r=>/^concept-/.test(r.id)&&!/placed on it/.test(r.note));
  let image=have?.image,why='';
  if(!image){try{image=await conceptRender({artwork,title,category,description})}catch(e){why=String(e.message||e).slice(0,200)}}
  const usedOld=!image&&Boolean(old); // a render that drew its own lettering still beats a blank front view; the graphic is placed on it and can be moved
  if(usedOld)image=old.image;
  if(!image)throw new Error(why||'No image model is connected, so no concept render could be made');
  const db=await pool.connect();
  try{
    await db.query('begin');
    const live=(await db.query('select data from tech_packs where id=$1 for update',[packId])).rows[0];if(!live){await db.query('rollback');return {front:false}}
    const pack=normalizeTechPack(live.data);
    if(!have&&!usedOld)pack.renderings=[{id:`concept-${Date.now().toString(36)}`,name:'Concept render',note:'Made from your description, with your own graphic placed on it. A first idea, not a final design.',image,parts:[]},...pack.renderings.filter(r=>!/^concept-/.test(r.id))].slice(0,6);
    // a sketch holding only the client's own graphic is not a picture of the product: it counts as empty, so the render still becomes the front view
    const empty=s=>!s.image||pack.artwork.some(a=>a.image===s.image);
    const sk=pack.sketches.find(s=>empty(s)&&/concept render/i.test(s.label))||(pack.sketches.every(empty)?pack.sketches.find(empty):null);
    if(sk){
      sk.image=image;sk.label='Front view — concept render';
      const art=pack.artwork.find(a=>a.image===artwork)||pack.artwork.find(a=>a.source==='upload')||pack.artwork[0];
      if(art&&!art.placements.some(pl=>pl.sketchId===sk.id))art.placements.push({sketchId:sk.id,...conceptPlacement({description,title}),widthIn:4,label:'Chest · drag to adjust'});
    }
    await db.query('update tech_packs set data=$2,updated_at=now() where id=$1',[packId,normalizeTechPack(pack)]);
    await db.query('commit');
    return {front:Boolean(sk),usedOld,why};
  }catch(e){await db.query('rollback').catch(()=>{});throw e}finally{db.release()}
}
async function enrichPhotoDraft(packId,{force=false,free=false,conceptPass=false}={}){
  const claimed=(await pool.query(`update tech_packs set ai_status='pending',ai_started_at=now(),ai_attempts=ai_attempts+$3,ai_error=null
    where id=$1 and (ai_status='pending' or $2) returning *`,[packId,force,free?0:1])).rows[0];
  if(!claimed)return;
  const row=(await pool.query(`select tp.*,p.title,p.product_type,p.description_html from tech_packs tp join products p on p.id=tp.product_id where tp.id=$1`,[packId])).rows[0];
  if(!row)return;
  try{
    const data=normalizeTechPack(row.data);
    let original=data.sketches.find(s=>s.image)?.image,artwork=null;
    const briefText=await productBriefText(row.product_id,row.description_html);
    if(!original&&!briefText)throw new NoProductError('There is no photo or brief on this product yet — add a photo under Callouts or write the brief, then run the assistant again.');
    let photo=original,crop=null,first,draft,seed,research=null,photos=[],product,where=null,cutout=null,graphic=null;
    if(original){
      // Only a decoder failure means the file is bad. An API error carries "invalid_request_error" in its text (a low
      // credit balance, a bad key) and must surface as what it is, never as "could not open this image".
      try{where=await locateProduct(original)}catch(e){
        app.log.warn({err:e.message,status:e.status,name:e.name,packId},'locate product failed');
        if(!(e.status>=400)&&/unsupported image|Input buffer|corrupt|premature|Invalid base64|No readable photo/i.test(e.message||''))throw new NoProductError('We could not open this image file. Replace it with a JPG or PNG (Callouts → View settings → Replace image) and try again.');
        if(e.status===400&&/could not process image|image.*(too large|exceeds|dimensions)/i.test(e.message||''))throw new NoProductError('The assistant could not take this image. Replace it with a JPG or PNG under 5 MB (Callouts → View settings → Replace image) and try again.');
        throw e}
      if(!where.found){
        // A graphic with words about the product is not a dead end: the graphic is the client's artwork, the description says what it goes on,
        // and the pack is drafted from the description. (Any other picture with no product in it still asks for a better one.)
        const named=String(row.title||'').trim().split(/\s+/).length>=2;
        if(where.artwork&&(briefText||named)){artwork=original;original='';app.log.info({packId,artwork:Boolean(where.artwork)},'no product in the photo: drafting from the description, the picture kept as artwork')}
        else throw new NoProductError(`We could not make out a product in this photo${where.issues?` (${where.issues})`:''}. Upload a screenshot where the product fills most of the frame, then try again.`)
      }
    }
    const briefFor=artwork?`${briefText}\n\nThe customer attached a picture that is a graphic (lettering, a logo or a pattern), not a photo of the product. Treat it as their artwork. Draft the product the title and brief describe. If they name more than one piece (a set, for example a hoodie and matching sweatpants), draft the first piece as the main product and list the other pieces in the description.`:briefText;
    if(!original){
      // no photo: draft from the brief and category norms; callouts stay unpinned until a sketch or photo lands
      const working=structuredClone(data);if(!working.sketches.length)working.sketches.push({id:`view-${Date.now().toString(36)}`,view:'front',label:'Front view — add a sketch or photo',image:'',garmentWidthIn:null,callouts:[]});
      const sizes=working.sizes,sampleSize=working.style.sampleSize||sizes[Math.floor(sizes.length/2)]||'';
      first=await draftFromBrief({title:row.title,notes:String(row.description_html||'').replace(/<[^>]+>/g,''),brief:briefFor,pomTemplate:working.pom.map(r=>({code:r.code,name:r.name,how:r.how})),sizes,sampleSize});
      product={title:row.title,product_type:productTypeLabel(first.draft),description_html:row.description_html};
      seed=normalizeTechPack({...seedTechPack({product}),sketches:working.sketches});seed.style.designer=working.style.designer;draft=first.draft;
      if(seed.pom.map(r=>r.code).join()!==working.pom.map(r=>r.code).join()){const second=await draftFromBrief({title:row.title,notes:String(row.description_html||'').replace(/<[^>]+>/g,''),brief:briefFor,pomTemplate:seed.pom.map(r=>({code:r.code,name:r.name,how:r.how})),sizes:seed.sizes,sampleSize:seed.style.sampleSize||sampleSize});draft=second.draft}
      if(draftLooksEmpty(draft))throw new NoProductError('The assistant could not draft enough from this brief. Add a photo, or more detail to the brief, and run it again.');
      draft.pomResearch={skipped:'no photo to research from'};
    }else{
      // a distinct graphic on the product (lettering, a logo, a print) is cropped out as a starting point for the artwork; the photo is untouched
      try{if(where.graphic?.present)graphic=await graphicCrop(original,where.graphic)}catch(e){app.log.warn({err:e.message,packId},'graphic not cropped')}
      if(!conceptPass)try{crop=await cropToBox(original,where.box);if(crop.coverage<0.92)photo=crop.image;else crop=null}catch(e){app.log.warn({err:e.message,packId},'crop failed, using the full photo')} // our own render is not cropped: the graphic's placement on it is measured on the whole picture
      const working=structuredClone(data);
      if(crop){working.sketches[0]={...working.sketches[0],image:photo,label:working.sketches[0].label||'Reference photo'};
        if(crop.coverage<0.85&&!conceptPass&&working.sketches.length<12)working.sketches.push({id:`photo-original-${Date.now().toString(36)}`,view:'detail',label:'Original upload',image:original,garmentWidthIn:null,callouts:[]})}
      photos=working.sketches.map(s=>s.image).filter(Boolean);
      // background removed as an extra view for the cover and the colourway tiles; the assistant still reads the real photo
      if(cutoutEnabled()){try{const c=await cutoutFromPhoto(photo);if(c.image){cutout=c;placeCutout(working,c)}else app.log.info({packId,quality:c.quality},'cut-out below the quality bar — crop kept')}catch(e){app.log.warn({err:e.message,packId},'cut-out failed')}}
      const sizes=working.sizes,sampleSize=working.style.sampleSize||sizes[Math.floor(sizes.length/2)]||'';
      const notes=String(row.description_html||'').replace(/<[^>]+>/g,'');
      // 1. draft against the current template, then re-seed for the classified product type so the measurements fit
      first=await draftFromPhotos({photos,title:row.title,notes,pomTemplate:working.pom.map(r=>({code:r.code,name:r.name,how:r.how})),sizes,sampleSize});
      product={title:row.title,product_type:productTypeLabel(first.draft),description_html:row.description_html};
      seed=normalizeTechPack({...seedTechPack({product}),sketches:working.sketches});seed.style.designer=working.style.designer;
      draft=first.draft;
      if(seed.pom.map(r=>r.code).join()!==working.pom.map(r=>r.code).join()){
        const second=await draftFromPhotos({photos,title:row.title,notes,pomTemplate:seed.pom.map(r=>({code:r.code,name:r.name,how:r.how})),sizes:seed.sizes,sampleSize:seed.style.sampleSize||sampleSize});
        draft=second.draft;
      }
      if(draftLooksEmpty(draft))throw new NoProductError(`The assistant could not read enough detail from this photo${where.product?` (it saw: ${where.product})`:''}. Try a larger, sharper picture of the product on its own.`);
      // 1b. measurements the photo could not give: cross-reference the same or comparable styles online
      try{research=await completeMeasurements(draft,{photo,pomTemplate:seed.pom.map(r=>({code:r.code,name:r.name,how:r.how})),product:{title:row.title,category:draft.category,description:draft.description,fabricSummary:draft.fabricSummary},sizes:seed.sizes,sampleSize:seed.style.sampleSize||sampleSize})}
      catch(e){app.log.warn({err:e.message,packId},'measurement research failed');draft.pomResearch={error:String(e.message||e).slice(0,200)}}
    }
    // the measurement check: unit slips converted, implausible values researched again or left blank, all of it written into the notes
    try{await vetMeasurements(draft,{photo:original?photo:'',pomTemplate:seed.pom.map(r=>({code:r.code,name:r.name,how:r.how})),product:{title:row.title,category:draft.category},sizes:seed.sizes,sampleSize:seed.style.sampleSize||(data.style.sampleSize||'')})}
    catch(e){app.log.warn({err:e.message,packId},'measurement check failed')}
    const drafted=normalizeTechPack(await applyDraftToPack(seed,draft,{photos,sizes:seed.sizes,sampleSize:seed.style.sampleSize||(data.style.sampleSize||''),model:first.model}));
    // an electronic product: the electrical facts and a first parts list, and the certifications that follow from them
    {const elecText=`${draft.category||''} ${row.title||''} ${draft.description||''}`;
     if(globalThis.FBElec.isElectronics(draft.category,row.title,draft.description)){try{applyElectronicsDraft(drafted,await draftElectronics({title:row.title,category:draft.category,description:draft.description,fabricSummary:draft.fabricSummary}),{text:elecText});Object.assign(drafted,normalizeTechPack(drafted))}catch(e){app.log.warn({err:e.message,packId},'electronics draft failed')}}}
    // the colours the assistant saw are replaced by the colours the pixels have, so the colourways and the tiles made from them are real
    // only measured on a clean cut-out: on a raw photo a busy backdrop would be counted as product colour, and the assistant's own colours are better than that
    if(original&&cutout?.image){try{const snapped=snapColours(drafted,await measureColours(cutout.image));if(snapped.changed){drafted.colorways=snapped.pack.colorways;drafted.bom=snapped.pack.bom;app.log.info({packId,changed:snapped.changed},'colours measured from the photo')}}catch(e){app.log.warn({err:e.message,packId},'colours not measured')}}
    if(original){try{if(!cwOn())drafted.renderings=mergeColorwayTiles(drafted.renderings,await renderColorways(cutout?.image||photo,drafted.colorways));if(cutout)placeCutout(drafted,cutout)}catch(e){app.log.warn({err:e.message,packId},'colourway tiles not rendered')}}
    // 2. merge with what the client has saved meanwhile — under a row lock so a save cannot slip in between
    const origSeed=normalizeTechPack({...seedTechPack({product:{title:row.title,product_type:row.product_type,description_html:row.description_html}}),sketches:data.sketches});origSeed.style.designer=data.style.designer;
    const db=await pool.connect();let merged;
    try{
      await db.query('begin');
      const live=(await db.query('select data,ai_draft prior_draft from tech_packs where id=$1 for update',[packId])).rows[0];
      const current=normalizeTechPack(live.data);
      // the client's view of the photo is the original; the draft's is the crop — line them up before merging
      const currentForMerge=structuredClone(current);if(crop&&currentForMerge.sketches[0]&&currentForMerge.sketches[0].image===original)currentForMerge.sketches[0].image=photo;
      let origForMerge=structuredClone(origSeed);if(crop&&origForMerge.sketches[0])origForMerge.sketches[0].image=photo;
      // A re-run over an earlier assistant draft: what the client changed is the difference from THAT draft, not from the blank
      // template. Without this the old assistant values counted as the client's own typing and were kept, so a re-run never
      // replaced a measurement and doubled the callouts. (Pictures are not in the snapshot; they are taken from the live pack.)
      if(live.prior_draft){
        origForMerge=normalizeTechPack(live.prior_draft);
        origForMerge.sketches=origForMerge.sketches.map(sk=>({...sk,image:currentForMerge.sketches.find(x=>x.id===sk.id)?.image||sk.image}));
      }
      merged=mergeClientEdits(origForMerge,currentForMerge,drafted);
      if(artwork)merged=withClientUpload(merged,artwork);
      if(graphic)merged=withArtwork(merged,{image:graphic.image,name:'Graphic from your photo',source:'cropped'});
      await db.query(`update tech_packs set data=$2,ai_status='done',ai_model=$3,ai_completed_at=now(),ai_error=null,ai_draft=$4,ai_draft_at=now() where id=$1`,[packId,merged,first.model,JSON.stringify(draftSnapshot(drafted))]); // the assistant's own output is kept so later edits can be measured against it // updated_at is left alone: it marks the client's own edits (idle follow-ups rely on it)
      await db.query('commit');
    }catch(e){await db.query('rollback').catch(()=>{});throw e}finally{db.release()}
    await pool.query(`update products set product_type=coalesce(nullif($2,''),product_type) where id=$1`,[row.product_id,product.product_type]);
    if(row.initiated_by==='client')await syncCardQuietly(row.product_id,merged);
    await pool.query(`insert into activities(client_id,product_id,type,summary,metadata) values($1,$2,'tech-pack',$3,$4)`,[row.client_id,row.product_id,`Assistant drafted the tech pack from ${original?'the photo':'the brief'} (${merged.sketches[0]?.callouts.length||0} callouts, ${merged.pom.filter(r=>Object.values(r.values).some(Boolean)).length} measurements${research?.filled?.length?`, ${research.filled.length} cross-referenced online`:''}${crop?', cropped to the product':''})`,{techPackId:packId,model:first.model,confidence:draft.confidence,located:where?.product||null,coverage:crop?.coverage??1,research:research?{identified:research.identified,requested:research.requested,filled:research.filled,stillMissing:research.stillMissing,comparables:research.comparables?.map(c=>c.url).filter(Boolean)}:draft.pomResearch?.error?{error:draft.pomResearch.error}:null}]);
    {const items=[];if(artwork)items.push({image:artwork,name:'Your upload',source:'upload'});if(graphic)items.push({image:graphic.image,name:'Graphic from your photo',source:'cropped'});
     if(items.length)deriveArt(packId,row.product_id,items).catch(err=>app.log.warn({err:err.message,packId},'art files not derived'))}
    // a graphic and no product picture: the concept render becomes the front view. It is then read like a photo (a second, free pass: the callouts are pinned on it and the
    // detail pictures cut from it) before the exchange starts, so a pack drawn from a description ends with a picture, pins and detail photos like any other.
    let frontSet=false;
    {const noProduct=k=>!k.image||merged.artwork.some(a=>a.image===k.image);
     const conceptArt=artwork||(merged.sketches.every(noProduct)?(merged.artwork.find(a=>a.source==='upload')||merged.artwork.find(a=>/upload/i.test(a.name))||merged.artwork[0])?.image:null);
     if(conceptArt){
       try{const made=await addConceptRender(packId,{artwork:conceptArt,title:row.title,category:draft.category,description:String(row.description_html||'').replace(/<[^>]+>/g,' ')});frontSet=made.front&&!conceptPass;
         if(made.usedOld)await pool.query(`insert into notifications(client_id,type,title,entity_type,entity_id) values($1,'tech-pack-ai',$2,'product',$3)`,[row.client_id,`The new concept render for ${row.title} could not be made (${made.why||'image model error'}), so the earlier render was put on the front view. Run the assistant again to try for a fresh one.`,row.product_id]).catch(()=>{})}
       catch(err){app.log.warn({err:err.message,packId},'concept render not made');
         await pool.query(`insert into notifications(client_id,type,title,entity_type,entity_id) values($1,'tech-pack-ai',$2,'product',$3)`,[row.client_id,`No concept render could be made for ${row.title}: ${String(err.message).slice(0,160)}. The front view is still empty. Run the assistant again, or add a picture under Callouts.`,row.product_id]).catch(()=>{})}}}
    if(frontSet)setImmediate(()=>enrichPhotoDraft(packId,{force:true,free:true,conceptPass:true}).catch(err=>app.log.warn({err:err.message,packId},'concept pass failed')));
    else startLoop(packId,{trigger:'build'}).catch(err=>app.log.warn({err:err.message,packId},'exchange not started')); // the developer assistant now tests the draft; the pop-up follows it
  }catch(e){
    const user=aiUserMessage(e),msg=user||String(e.message||e).slice(0,500);
    // an API-side failure (key, credits, rate limit, outage) is ours: the client is told so, never asked for another photo
    const apiSide=!user&&(e.status>=400||/"type":"error"|_error"/.test(e.message||''));
    const stored=apiSide?'The assistant could not run just now. This is on our side, not your photo — Future Basics has been notified and will run it for you.':msg;
    app.log.warn({err:e.message,status:e.status,name:e.name,packId,attempt:claimed.ai_attempts},'photo draft enrichment failed');
    // our failure does not spend one of the client's three tries
    await pool.query(`update tech_packs set ai_status='failed',ai_error=$2,ai_attempts=case when $3 then greatest(ai_attempts-1,0) else ai_attempts end where id=$1`,[packId,stored.slice(0,500),apiSide]).catch(()=>{});
    await notifyAiFailure(row,{message:msg,userFacing:Boolean(user),attempt:claimed.ai_attempts}).catch(err=>app.log.warn({err:err.message},'ai failure notice failed'));
  }
}
// Tells Future Basics every time, and the client when the photo itself was the problem (so they can send a better one).
async function notifyAiFailure(row,{message,userFacing,attempt}){
  const c=(await pool.query(`select c.id,c.name,c.contact_name,coalesce(nullif(c.contact_email,''),c.allowed_emails[1]) email from clients c where c.id=$1`,[row.client_id])).rows[0];
  const link=`${clientHubUrl}/tech-packs/${row.product_id}`;
  await pool.query(`insert into notifications(client_id,type,title,entity_type,entity_id) values($1,'tech-pack-ai',$2,'product',$3)`,
    [row.client_id,userFacing?`Assistant could not read ${c?.name||'the client'}'s photo for ${row.title} — ${message} ${c?.email?'The client has been asked for a clearer photo.':''}`:`Assistant failed on ${c?.name||'the client'}'s ${row.title} (attempt ${attempt}): ${message}. Re-run it from the tech pack, or draft it by hand.`,row.product_id]);
  if(!userFacing||!c?.email||row.initiated_by!=='client')return;
  const first=(c.contact_name||'').split(' ')[0];
  await sendHubEmail({to:c.email,subject:`We couldn't read your photo for ${row.title}`,html:hubEmailShell('One more photo, please',
    `<p>Hi${first?' '+emailEscape(first):''},</p><p>Thanks for starting a tech pack for <strong>${emailEscape(row.title)}</strong>. ${emailEscape(message)}</p>
     <p>Open your draft, replace the photo under <strong>Callouts → View settings</strong>, and press <strong>Try again</strong> — or simply reply to this email with a better picture and we will take it from there.</p>${hubButton(link,'Open your tech pack')}
     <p style="color:#717177;font-size:13px">A clear photo of the product on its own, filling most of the frame, works best.</p>`)});
}
// Deploys and restarts kill background runs. Anything still "pending" after a few minutes is picked up again, up to a limit.
async function runAiRecovery(){
  if(!aiEnabled())return 0;
  const stuck=(await pool.query(`select id,ai_attempts from tech_packs where ai_status='pending' and coalesce(ai_started_at,created_at)<now()-make_interval(mins=>$1)`,[AI_STALE_MINUTES])).rows;
  let restarted=0;
  for(const r of stuck){
    if(r.ai_attempts>=AI_MAX_ATTEMPTS){
      const row=(await pool.query(`update tech_packs set ai_status='failed',ai_error=$2 where id=$1 returning tech_packs.*,(select title from products p where p.id=tech_packs.product_id) title`,[r.id,`The assistant did not finish after ${AI_MAX_ATTEMPTS} attempts.`])).rows[0];
      if(row)await notifyAiFailure(row,{message:row.ai_error,userFacing:false,attempt:r.ai_attempts}).catch(()=>{});
      continue;
    }
    restarted++;setImmediate(()=>enrichPhotoDraft(r.id).catch(e=>app.log.warn({err:e.message},'ai recovery run failed')));
  }
  if(stuck.length)app.log.info({stuck:stuck.length,restarted},'ai recovery sweep');
  return restarted;
}
// Packs that failed for our own reasons (credit, key, outage) run again by themselves once a live test call goes through, a few at a time,
// at least ten minutes apart, up to AUTO_RETRY_LIMIT times each. A pack that fails for its photo is never retried: that needs the client.
const AI_AUTO_BATCH=3,AI_AUTO_GAP_MINUTES=10;
async function runAiAutoRetry({probe=probeAssistant}={}){
  if(!aiEnabled())return {status:'off',started:0};
  const waiting=(await pool.query(`select count(*)::int n from tech_packs where ai_status='failed' and ai_error ilike '%on our side%' and published_at is null and ai_auto_retries<$1 and coalesce(ai_started_at,updated_at)>now()-interval '14 days'`,[AUTO_RETRY_LIMIT])).rows[0].n;
  if(!waiting)return {status:'idle',started:0};
  const live=process.env.AI_FIXTURE?{ok:true}:await probe(PROBE_MODEL); // the test fixture stands in for a working assistant
  if(!live.ok){app.log.info({waiting,kind:live.kind},'assistant auto-retry waiting: the assistant is not working yet');return {status:'waiting',started:0,waiting,kind:live.kind}}
  const rows=(await pool.query(`update tech_packs set ai_auto_retries=ai_auto_retries+1 where id in (
      select tp.id from tech_packs tp where tp.ai_status='failed' and tp.ai_error ilike '%on our side%' and tp.published_at is null and tp.ai_auto_retries<$1
        and coalesce(tp.ai_started_at,tp.updated_at)>now()-interval '14 days' and coalesce(tp.ai_started_at,tp.updated_at)<now()-make_interval(mins=>$2)
      order by tp.ai_started_at asc nulls first limit $3 for update skip locked)
    returning id,client_id,product_id,ai_auto_retries,(select title from products p where p.id=tech_packs.product_id) title`,[AUTO_RETRY_LIMIT,AI_AUTO_GAP_MINUTES,AI_AUTO_BATCH])).rows;
  for(const r of rows){
    await pool.query(`insert into activities(client_id,product_id,type,summary,metadata) values($1,$2,'tech-pack',$3,$4)`,[r.client_id,r.product_id,`Assistant re-running the tech pack for ${r.title} by itself after an earlier failure (try ${r.ai_auto_retries} of ${AUTO_RETRY_LIMIT})`,{techPackId:r.id,auto:true,reason:'auto-retry'}]).catch(()=>{});
    await startAiRun({id:r.id});
  }
  if(rows.length)app.log.info({started:rows.length,waiting},'assistant auto-retry started runs');
  return {status:'started',started:rows.length,waiting};
}
// ---- The independent spec check ----
// Renders the product from the tech pack alone and compares the render with the client's photo and prompt (see check.js). It starts by itself
// when a client submits a pack, and staff can run it again. Staff only: nothing here reaches the client. A check that fails is tried again by the
// "Spec checks" job, up to three times; a missing or failing image model never fails the check, it just means there is no render.
const CHECK_MANUAL_PER_DAY=Number(process.env.CHECK_MANUAL_PER_DAY)||6,CHECK_MAX_ATTEMPTS=3,checkDir=()=>join(uploadDir,'checks');
async function startSpecCheck(row,{trigger='manual',actor=null}={}){
  if(!aiEnabled())return {skipped:'off'};
  if(trigger==='manual'){
    const n=(await pool.query(`select count(*)::int n from tech_pack_checks where product_id=$1 and trigger='manual' and created_at>now()-interval '24 hours'`,[row.product_id])).rows[0].n;
    if(n>=CHECK_MANUAL_PER_DAY)return {limited:true,limit:CHECK_MANUAL_PER_DAY};
    const open=(await pool.query(`select id from tech_pack_checks where tech_pack_id=$1 and status='pending' and created_at>now()-interval '10 minutes' limit 1`,[row.id])).rows[0];
    if(open)return {id:open.id,already:true};
  }
  const made=(await pool.query(`insert into tech_pack_checks(tech_pack_id,product_id,client_id,pack_version,pack_updated_at,trigger,requested_by) values($1,$2,$3,$4,$5,$6,$7)
    on conflict do nothing returning id`,[row.id,row.product_id,row.client_id,row.version||0,row.updated_at,trigger,actor])).rows[0];
  if(!made)return {skipped:'already-checked'};
  setImmediate(()=>runSpecCheckJob(made.id).catch(e=>app.log.warn({err:e.message,checkId:made.id},'spec check failed to start')));
  return {id:made.id};
}
async function runSpecCheckJob(checkId){
  const claimed=(await pool.query(`update tech_pack_checks set attempts=attempts+1,started_at=now(),error=null where id=$1 and status='pending' returning *`,[checkId])).rows[0];
  if(!claimed)return;
  try{
    const row=(await pool.query(`select tp.id,tp.product_id,tp.client_id,tp.data,tp.updated_at,p.title,p.product_type,p.description_html,c.name client_name from tech_packs tp join products p on p.id=tp.product_id join clients c on c.id=tp.client_id where tp.id=$1`,[claimed.tech_pack_id])).rows[0];
    if(!row)throw new Error('The tech pack no longer exists');
    const prompt=[`Title: ${row.title}`,await productBriefText(row.product_id,row.description_html)].filter(Boolean).join('\n');
    const heroRow=await currentHero(row.id);let heroBuf=null;if(heroRow){try{heroBuf=await heroBuffer(heroRow)}catch{heroBuf=null}}
    const r=await runSpecCheck({pack:row.data,product:{title:row.title,product_type:row.product_type},promptText:prompt,hero:heroBuf});
    if(heroBuf)await pool.query('update tech_pack_checks set hero_id=$2 where id=$1',[checkId,heroRow.id]);
    await mkdir(checkDir(),{recursive:true});
    const renders=[];for(const x of r.renders){const file=`${checkId}-${x.view}.jpg`;await writeFile(join(checkDir(),file),x.buffer);renders.push({view:x.view,label:x.label,file})}
    await pool.query(`update tech_pack_checks set status='done',completed_at=now(),render_status=$2,render_error=$3,provider=$4,image_model=$5,check_model=$6,brief=$7,verdict=$8,score=$9,verdict_label=$10,renders=$11,pack_updated_at=$12 where id=$1`,
      [checkId,r.renderStatus,r.renderError,r.provider,r.imageModel,r.checkModel,JSON.stringify(r.brief),JSON.stringify(r.verdict),r.verdict.score,r.verdict.verdict,JSON.stringify(renders),row.updated_at]);
    if(claimed.trigger!=='loop')await pool.query(`insert into activities(client_id,product_id,type,summary,metadata) values($1,$2,'tech-pack',$3,$4)`,[row.client_id,row.product_id,`Spec check on ${row.title}: ${r.verdict.verdict.replace(/-/g,' ')} (${r.verdict.score}/100)${r.renderStatus==='rendered'?'':', no render'}`,{techPackId:row.id,checkId,score:r.verdict.score}]).catch(()=>{});
    if(claimed.trigger!=='loop'&&(r.verdict.verdict==='does-not-resemble'||(r.verdict.verdict!=='cannot-judge'&&r.verdict.score<60)))
      await pool.query(`insert into notifications(client_id,type,title,entity_type,entity_id) values($1,'tech-pack-check',$2,'product',$3)`,[row.client_id,`Spec check: ${row.client_name}'s ${row.title} does not match its photo (${r.verdict.score}/100) — ${clipText(r.verdict.summary,140)}`,row.product_id]).catch(()=>{});
  }catch(e){
    const msg=checkErrorText(e);app.log.warn({err:String(e.message||e).slice(0,300),checkId},'spec check failed');
    await pool.query(`update tech_pack_checks set error=$2,status=case when attempts>=$3 then 'failed' else status end,completed_at=case when attempts>=$3 then now() else null end where id=$1`,[checkId,msg,CHECK_MAX_ATTEMPTS]).catch(()=>{});
  }
}
// What staff are told when a check could not finish: a sentence, never the raw API reply.
const checkErrorText=e=>e?.status===401||e?.status===403?'The assistant refused its key (Anthropic).':/credit balance/i.test(String(e?.message))?'The assistant is out of credit (Anthropic).':String(e?.message||e).replace(/\s?\d{3}\s*\{[\s\S]*$/,'').slice(0,240)||'Unknown error';
const clipText=(t,n)=>String(t||'').replace(/\s+/g,' ').trim().slice(0,n);
// A check that was waiting or failed part-way (a deploy, an API error) is picked up again a few minutes later.
async function runSpecCheckRecovery(){
  await pool.query(`update tech_pack_loops set status='failed',stage='done',error='The exchange did not finish',finished_at=now() where status='running' and created_at<now()-interval '15 minutes'`).catch(()=>{});
  const stuck=(await pool.query(`select id,attempts from tech_pack_checks where status='pending' and coalesce(started_at,created_at)<now()-interval '8 minutes' order by created_at limit 3`)).rows;
  let n=0;for(const r of stuck){if(r.attempts>=CHECK_MAX_ATTEMPTS){await pool.query(`update tech_pack_checks set status='failed',completed_at=now(),error=coalesce(error,'The check did not finish') where id=$1`,[r.id]);continue}await runSpecCheckJob(r.id);n++}
  return n;
}
async function checkView(row,{withImages=false}={}){
  if(!row)return null;
  const renders=[];
  for(const x of row.renders||[]){const r={view:x.view,label:x.label};if(withImages){try{r.dataUrl='data:image/jpeg;base64,'+(await readFile(join(checkDir(),x.file))).toString('base64')}catch{r.missing=true}}renders.push(r)}
  return {id:row.id,status:row.status,trigger:row.trigger,attempts:row.attempts,createdAt:row.created_at,completedAt:row.completed_at,packVersion:row.pack_version,score:row.score,verdict:row.verdict_label||row.verdict?.verdict||null,summary:row.verdict?.summary||'',
    attributes:row.verdict?.attributes||[],discrepancies:row.verdict?.discrepancies||[],renders,renderStatus:row.render_status,renderError:row.render_error,provider:row.provider,imageModel:row.image_model,checkModel:row.check_model,error:row.error||null,heroId:row.hero_id||null,
    brief:withImages?row.brief:undefined};
}
// ---- The design assistant and the developer assistant, working on one pack ----
// After the assistant drafts a pack, the developer assistant (the spec check) draws it from the pack alone and compares it with the photo; the design assistant
// answers the findings and fixes descriptive fields; the developer assistant looks again. Every step is written to an event log that the pop-up shows as it
// happens. Nothing here can fail a build: if any step goes wrong the draft stays as it was. A change that makes the score worse is taken back.
const LOOP_ON=()=>process.env.BUILD_LOOP!=='off'&&aiEnabled();
const LOOP_ROUNDS=()=>{const n=Number(process.env.BUILD_LOOP_ROUNDS);return Number.isFinite(n)&&process.env.BUILD_LOOP_ROUNDS!==undefined&&process.env.BUILD_LOOP_ROUNDS!==''?Math.max(0,Math.min(6,Math.floor(n))):4};
const LOOP_THRESHOLD=()=>Number(process.env.BUILD_LOOP_THRESHOLD)||90; // the bar: below it a pack is never "ready"
const trunc=(t,n)=>{const x=String(t??'').replace(/\s+/g,' ').trim();return x.length>n?x.slice(0,n-1)+'…':x};
async function loopSay(loopId,{agent,kind='say',text,stage=null,score=null,data=null}){
  const ev={at:new Date().toISOString(),agent,kind,text:trunc(text,360),...(score!=null?{score}:{}),...(data?{data}:{})};
  await pool.query(`update tech_pack_loops set events=events||jsonb_build_array(jsonb_build_object('id',jsonb_array_length(events),'at',$2::text,'agent',$3::text,'kind',$4::text,'text',$5::text)||$6::jsonb),stage=coalesce($7,stage) where id=$1`,
    [loopId,ev.at,agent,kind,ev.text,JSON.stringify({...(ev.score!=null?{score:ev.score}:{}),...(ev.data?{data:ev.data}:{}),...(stage?{stage}:{})}),stage]).catch(e=>app.log.warn({err:e.message},'loop event not written'));
}
function loopView(row){
  if(!row)return null;
  return {id:row.id,status:row.status,trigger:row.trigger,stage:row.stage,events:row.events||[],changes:(row.changes||[]).map(c=>({id:c.id,label:c.label,from:c.from,to:c.to,reason:c.reason,undone:Boolean(c.undone)})),startScore:row.start_score,finalScore:row.final_score,rounds:row.rounds,outcome:row.outcome||null,bar:LOOP_THRESHOLD(),error:row.error||null,createdAt:row.created_at,finishedAt:row.finished_at};
}
const latestLoop=async packId=>loopView((await pool.query('select * from tech_pack_loops where tech_pack_id=$1 order by created_at desc limit 1',[packId])).rows[0]);
async function startLoop(packId,{trigger='build',actor=null}={}){
  if(!LOOP_ON())return {skipped:'off'};
  const row=(await pool.query('select id,product_id,client_id,published_at from tech_packs where id=$1',[packId])).rows[0];
  if(!row||row.published_at)return {skipped:'published'};
  const running=(await pool.query(`select id from tech_pack_loops where tech_pack_id=$1 and status='running' and created_at>now()-interval '15 minutes' limit 1`,[packId])).rows[0];
  if(running)return {skipped:'running',id:running.id};
  if(trigger==='manual'){const n=(await pool.query(`select count(*)::int n from tech_pack_loops where product_id=$1 and trigger='manual' and created_at>now()-interval '24 hours'`,[row.product_id])).rows[0].n;if(n>=CHECK_MANUAL_PER_DAY)return {limited:true,limit:CHECK_MANUAL_PER_DAY}}
  const made=(await pool.query(`insert into tech_pack_loops(tech_pack_id,product_id,client_id,trigger,requested_by,stage) values($1,$2,$3,$4,$5,$6) returning id`,[row.id,row.product_id,row.client_id,trigger,actor,trigger==='build'?'compare':'compare'])).rows[0];
  setImmediate(()=>runLoopBody(made.id).catch(e=>app.log.warn({err:e.message,loopId:made.id},'exchange failed')));
  return {id:made.id};
}
async function runLoopBody(loopId){
  const L=(await pool.query('select * from tech_pack_loops where id=$1',[loopId])).rows[0];if(!L||L.status!=='running')return;
  const pause=Number(process.env.LOOP_STEP_DELAY_MS)||0; // test hook: slows the exchange so the pop-up can be watched
  const say=async e=>{await loopSay(loopId,e);if(pause)await new Promise(r=>setTimeout(r,pause))},threshold=LOOP_THRESHOLD(),rounds=LOOP_ROUNDS();
  const load=async()=>(await pool.query(`select tp.id,tp.product_id,tp.client_id,tp.data,tp.initiated_by,tp.updated_at,p.title,p.product_type,p.description_html,c.name client_name from tech_packs tp join products p on p.id=tp.product_id join clients c on c.id=tp.client_id where tp.id=$1`,[L.tech_pack_id])).rows[0];
  // one check inside the exchange: it runs now and its failure ends the exchange instead of waiting for the retry job
  const check=async()=>{
    const made=(await pool.query(`insert into tech_pack_checks(tech_pack_id,product_id,client_id,pack_version,pack_updated_at,trigger,loop_id,requested_by) select tp.id,tp.product_id,tp.client_id,tp.version,tp.updated_at,'loop',$2,$3 from tech_packs tp where tp.id=$1 returning id`,[L.tech_pack_id,loopId,L.requested_by])).rows[0];
    await runSpecCheckJob(made.id);
    const r=(await pool.query('select * from tech_pack_checks where id=$1',[made.id])).rows[0];
    if(r.status!=='done'){await pool.query(`update tech_pack_checks set status='failed',completed_at=now() where id=$1 and status<>'done'`,[made.id]);throw new Error(r.error||'The check could not finish')}
    return r;
  };
  let final=null,start=null,row=null;
  try{
    row=await load();if(!row)throw new Error('The tech pack no longer exists');
    const prompt=[`Title: ${row.title}`,await productBriefText(row.product_id,row.description_html)].filter(Boolean).join('\n');
    const pk=normalizeTechPack(row.data),mine={callouts:pk.sketches.reduce((n,s)=>n+s.callouts.length,0),poms:pk.pom.length,bom:pk.bom.length};
    // The reference picture first: the photo redrawn clean by an image model, so the render the developer assistant tests is guided by the real product, not by words alone.
    let heroNote='';
    // a concept render already is the reference picture (and a model redrawing it would drop the client's own logo, which sits on it as a placement)
    const conceptFront=normalizeTechPack((await pool.query('select data from tech_packs where id=$1',[L.tech_pack_id])).rows[0]?.data).sketches.some(k=>k.image&&/concept render/i.test(k.label||''));
    if(conceptFront)await say({agent:'design',kind:'say',stage:'draft',text:'The concept picture is the reference picture here: your own graphic sits on it, so I am using it as it is.'});
    if(!conceptFront&&process.env.HERO_AUTO!=='off'&&heroConfig().configured&&!(await currentHero(L.tech_pack_id))&&await studioCapReached()){
      await say({agent:'design',kind:'say',stage:'draft',text:'The reference picture is queued: today\'s automatic limit is reached, so Future Basics will add it.'});
    }else if(!conceptFront&&process.env.HERO_AUTO!=='off'&&heroConfig().configured&&!(await currentHero(L.tech_pack_id))){
      await say({agent:'design',kind:'say',stage:'draft',text:'Making a clean reference picture from your photo (the best of a few tries) before the test.'});
      const hr=(await pool.query('select id,product_id,client_id,data from tech_packs where id=$1',[L.tech_pack_id])).rows[0],st=hr?await startHero(hr,{actor:L.requested_by,trigger:'auto'}):{};
      if(st.id){await runHero(st.id);const h=(await pool.query('select status,candidates,chosen,error from tech_pack_heroes where id=$1',[st.id])).rows[0],c=h?.candidates?.[h.chosen];
        if(h?.status==='approved')await say({agent:'design',kind:'say',stage:'draft',text:`Reference picture ready and approved: ${c?.total??'–'}/100 faithful to the photo${c?.drift!=null?`, colours within ${c.drift} of the photo's`:''}${c?.refined?' (corrected against the photo)':''}.`});
        else if(h?.status==='ready')await say({agent:'design',kind:'say',stage:'draft',text:`Reference picture ready: ${c?.total??'–'}/100 faithful to the photo${c?.drift!=null?`, colours within ${c.drift} of the photo's`:''}. It waits for a person to approve it.`});
        else heroNote=`The reference picture could not be made (${h?.error||'unknown error'}), so this test uses the written pack alone.`}
      else if(st.unavailable||st.limited)heroNote=st.unavailable||st.limited;
      if(heroNote)await say({agent:'design',kind:'say',stage:'draft',text:heroNote});
    }
    await say(L.trigger==='build'?{agent:'design',kind:'say',stage:'compare',text:`First draft is done: ${mine.callouts} callouts, ${mine.poms} measurements and ${mine.bom} materials. Over to you, developer assistant: please test it.`}
      :{agent:'design',kind:'say',stage:'compare',text:'Developer assistant, here is the pack again. Could you take a fresh look?'});
    const cfg=imageConfig();
    await say({agent:'developer',kind:'say',stage:'compare',text:cfg.configured&&cfg.provider!=='fixture'?'Thanks. I will not look at the photo: I build the product from the materials, colours and measurements alone. Drawing it now…':'Thanks. I will not look at the photo: I read the materials, colours and measurements alone and compare what they describe with it.'});
    const c1=await check(),v1=c1.verdict||{};start=c1.score;
    await pool.query('update tech_pack_loops set start_score=$2 where id=$1',[loopId,start]);
    await say({agent:'developer',kind:'verdict',stage:'compare',score:start,text:v1.summary||'Here is what I found.'});
    for(const d of (v1.discrepancies||[]).slice(0,3))await say({agent:'developer',kind:'finding',text:`${d.title}. ${d.detail}`});
    final=start;
    // The exchange goes on until the pack reads as the product in the photo (the bar), the design assistant has nothing left to try, or two rounds in a row gain nothing.
    // It is only "ready" at or above the bar: below it, the pack is handed to a person with what is still open.
    const all=[],history=[];let cur_=c1,curScore=start,curCheckId=c1.id,stalls=0,stopped='';
    const unfixable=v1.verdict==='cannot-judge'||!(v1.discrepancies||[]).length||start>=threshold||rounds<1;
    if(unfixable){
      await say({agent:'design',kind:'say',stage:'done',text:v1.verdict==='cannot-judge'?'The developer assistant could not judge this one, so I am leaving the draft as it is.':start>=threshold?'Nothing I would change: the pack reads as the product in your photo.':'I will leave the draft as it is for a person to review.'});
    }else{
      for(let round=1;round<=rounds;round++){
        await say({agent:'design',kind:'think',stage:'review',text:round===1?'Okay, let me go through those findings against your photo…':`Round ${round}: back to what is still open (${curScore}/100, the bar is ${threshold}). Let me think about it…`});
        const cur=await load();
        const r=await reconcile({pack:cur.data,photos:packPhotos(cur.data),verdict:cur_.verdict,promptText:prompt,history});
        for(const d of r.decisions)await say({agent:'design',kind:'decision',text:d.say});
        if(!r.changes.length){stopped='nothing';await say({agent:'design',kind:'say',stage:'done',text:round===1?'I am keeping the draft as it is.':'I have nothing more I can change from these findings.'});break}
        const db=await pool.connect();let done;
        try{
          await db.query('begin');
          const live=(await db.query('select data,status,published_at from tech_packs where id=$1 for update',[L.tech_pack_id])).rows[0];
          done=live.status==='submitted'||live.published_at?{applied:[],skipped:r.changes,pack:live.data}:applyChanges(live.data,r.changes); // a pack already sent to the factory is never edited behind the client's back
          if(done.applied.length)await db.query('update tech_packs set data=$2 where id=$1',[L.tech_pack_id,done.pack]); // updated_at is left alone: it marks a person's last edit
          await db.query('commit');
        }catch(e){await db.query('rollback').catch(()=>{});throw e}finally{db.release()}
        if(!done.applied.length){stopped='edited';await say({agent:'design',kind:'say',stage:'done',text:'The pack was edited or sent while I was reviewing, so I left it exactly as it is.'});break}
        const applied=done.applied;if(cur.initiated_by==='client')await syncCardQuietly(cur.product_id,done.pack);
        all.push(...applied);
        await pool.query('update tech_pack_loops set changes=$2,rounds=$3 where id=$1',[loopId,JSON.stringify(all),round]);
        await say({agent:'design',kind:'say',stage:'revise',text:`Changing ${applied.length} thing${applied.length===1?'':'s'}:`});
        for(const c of applied)await say({agent:'design',kind:'change',data:{from:trunc(c.from,80),to:trunc(c.to,80)},text:`${c.label}: ${trunc(c.from,60)||'(empty)'} → ${trunc(c.to,60)}`});
        await say({agent:'developer',kind:'say',stage:'recheck',text:'Thanks, that helps. Testing the changed pack from scratch…'});
        const c2=await check(),baseline=curScore;
        if(c2.score<baseline-2){ // worse: take this round's changes back and try something else
          const live=(await pool.query('select data from tech_packs where id=$1',[L.tech_pack_id])).rows[0],back=revertChanges(live.data,applied);
          await pool.query('update tech_packs set data=$2 where id=$1',[L.tech_pack_id,back.pack]);
          if(cur.initiated_by==='client')await syncCardQuietly(cur.product_id,back.pack);
          const ids=new Set(applied.map(c=>c.id));for(let i=0;i<all.length;i++)if(ids.has(all[i].id)&&!all[i].undone)all[i]={...all[i],undone:true};
          await pool.query('update tech_pack_loops set changes=$2 where id=$1',[loopId,JSON.stringify(all)]);
          history.push({round,score:c2.score,result:'made it worse',tried:applied.map(c=>c.label)});stalls++;
          await say({agent:'developer',kind:'verdict',stage:round<rounds&&stalls<2?'review':'done',score:c2.score,text:`Lower than before (${baseline}). I am taking those changes back.`});
        }else{
          const gain=c2.score-baseline;cur_=c2;curScore=c2.score;curCheckId=c2.id;final=c2.score;stalls=gain<=1?stalls+1:0;
          history.push({round,score:c2.score,result:gain>1?'helped':'did not help',tried:applied.map(c=>c.label)});
          await say({agent:'developer',kind:'verdict',stage:final>=threshold||round>=rounds||stalls>=2?'done':'review',score:final,text:final>=threshold?`Up to ${final}. That clears the bar of ${threshold}.`:gain>1?`Up from ${baseline} to ${final}. Still short of ${threshold}.`:`About the same as before (${baseline}). Still short of ${threshold}.`});
        }
        final=curScore;
        if(final>=threshold){stopped='passed';break}
        if(stalls>=2){stopped='stalled';break}
      }
    }
    const passed=final>=threshold&&v1.verdict!=='cannot-judge',kept=all.filter(c=>!c.undone).length;
    // What is still open goes in front of the person who has to finish it.
    if(!passed&&cur_!==c1)for(const d of (cur_.verdict?.discrepancies||[]).slice(0,3))await say({agent:'developer',kind:'finding',text:`Still open: ${d.title}. ${d.detail}`});
    // Once the pack reads as the product in the photo, its final render goes to Meshy for the STL (unless switched off or over the daily limit).
    let autoModelRow=null;
    if(passed&&process.env.MESH_AUTO!=='off'&&meshConfig().configured&&final>=MESH_MIN_SCORE()&&curCheckId){
      const cr=(await pool.query('select id,product_id,client_id,version,data,updated_at from tech_packs where id=$1',[L.tech_pack_id])).rows[0];
      const have=Number((await pool.query(`select count(*)::int n from tech_pack_models where tech_pack_id=$1 and status in ('running','done')`,[L.tech_pack_id])).rows[0].n);
      if(cr&&(!have||kept)&&(await modelGate(cr,{checkId:curCheckId})).ok){autoModelRow=cr;await say({agent:'system',kind:'say',stage:'done',text:`The pack reads as the product in your photo (${final}/100). Sending its final render to Meshy to make the 3D model.`})}
    }
    const heroNow=await currentHero(L.tech_pack_id),heroPending=Boolean(heroNow&&heroNow.status!=='approved');
    await say({agent:'system',kind:'done',stage:'done',data:{outcome:passed?'passed':'needs-review',score:final,bar:threshold,heroPending},text:passed?(heroPending?`Scored ${final}/100, above the bar of ${threshold}. One step left: a person approves the reference picture (Check tab).`:`Ready: ${final}/100, above the bar of ${threshold}.`):`Not ready: ${final}/100, and the bar is ${threshold}. A person needs to review what is still open.`});
    await pool.query(`update tech_pack_loops set status='done',stage='done',final_score=$2,final_check_id=$3,outcome=$4,finished_at=now() where id=$1`,[loopId,final,curCheckId||null,passed?'passed':'needs-review']);
    if(autoModelRow)startModel(autoModelRow,{actor:null,source:heroNow&&heroNow.status==='approved'?'hero':'render',checkId:curCheckId}).catch(e=>app.log.warn({err:e.message},'automatic 3D model failed'));
    // the colourway pictures, drawn from the approved reference once the pack has settled (what a customer gets without anyone starting it)
    if(process.env.CW_AUTO!=='off'&&cwOn()&&(await currentHero(L.tech_pack_id))?.status==='approved'){
      const cr=(await pool.query('select id,product_id,client_id,data from tech_packs where id=$1',[L.tech_pack_id])).rows[0],cs=cr?await startColourways(cr,{actor:L.requested_by,trigger:'build'}):{};
      if(cs.id&&!cs.already)setImmediate(()=>runColourways(cs.id));
    }
    await pool.query(`insert into activities(client_id,product_id,type,summary,metadata) values($1,$2,'tech-pack',$3,$4)`,[row.client_id,row.product_id,`Design and developer assistants went over ${row.title}: ${start}/100${final!==start?` → ${final}/100`:''}${kept?`, ${kept} change${kept===1?'':'s'} made`:''}${passed?', ready':`, below the bar of ${threshold}: needs a person`}`,{techPackId:L.tech_pack_id,loopId,start,final,passed}]).catch(()=>{});
    // every pack under the bar is in the console's queue; a message goes out only when it is far from the photo
    if(!passed&&(final<60||cur_.verdict?.verdict==='does-not-resemble'))await pool.query(`insert into notifications(client_id,type,title,entity_type,entity_id) values($1,'tech-pack-check',$2,'product',$3)`,[row.client_id,`Needs a person: ${row.client_name}'s ${row.title} reached ${final}/100 after the assistants went over it (the bar is ${threshold})`,row.product_id]).catch(()=>{});
  }catch(e){
    const msg=checkErrorText(e);app.log.warn({err:String(e.message||e).slice(0,300),loopId},'exchange failed');
    await say({agent:'system',kind:'done',stage:'done',text:'The assistants could not finish going over this one. Your draft is unchanged.'});
    await pool.query(`update tech_pack_loops set status='failed',stage='done',error=$2,final_score=$3,finished_at=now() where id=$1`,[loopId,msg,final]).catch(()=>{});
  }
}
app.get('/v1/admin/products/:id/tech-pack/check',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  if(!UUID_RE.test(String(req.params.id)))return reply.code(404).send({error:'Product not found'});
  const pack=(await pool.query('select id,updated_at,version from tech_packs where product_id=$1',[req.params.id])).rows[0];if(!pack)return reply.code(404).send({error:'Tech pack not found'});
  const rows=(await pool.query('select * from tech_pack_checks where product_id=$1 order by created_at desc limit 6',[req.params.id])).rows;
  const latest=await checkView(rows[0],{withImages:true});
  const img=imageConfig();
  const loops=(await pool.query('select * from tech_pack_loops where product_id=$1 order by created_at desc limit 4',[req.params.id])).rows.map(loopView);
  const mrows=(await pool.query('select * from tech_pack_models where product_id=$1 order by created_at desc limit 1',[req.params.id])).rows,mc=meshConfig();
  const heroRow=(await pool.query(`select * from tech_pack_heroes where product_id=$1 and status<>'superseded' order by (status in ('generating','ready','approved')) desc,created_at desc limit 1`,[req.params.id])).rows[0];
  const hero=await heroView(heroRow),heroCfg=heroConfig();
  const model=await modelView(mrows[0],{withThumb:true}),gate=await modelGate({id:pack.id,updated_at:pack.updated_at});if(model)model.stale=Boolean(model.status==='done'&&model.packVersion!==(pack.version||0));
  return {enabled:aiEnabled(),loopEnabled:LOOP_ON(),loop:loops[0]||null,loopHistory:loops.slice(1),hero,colourways:await latestColourways(pack.id),heroConfig:{provider:heroCfg.provider,configured:heroCfg.configured,model:heroCfg.model||null},model,modelGate:gate,modelAuto:process.env.MESH_AUTO!=='off',modelConfig:{provider:mc.provider,configured:mc.configured,model:mc.model},image:{provider:img.provider,configured:img.configured,model:img.model,note:img.note||null},latest,
    stale:Boolean(rows[0]&&rows[0].status==='done'&&rows[0].pack_updated_at&&new Date(pack.updated_at)>new Date(rows[0].pack_updated_at)),
    history:await Promise.all(rows.slice(1).map(r=>checkView(r))),manualLimit:CHECK_MANUAL_PER_DAY,
    renderChoices:rows.filter(r=>r.status==='done'&&r.render_status==='rendered'&&(r.renders||[]).length).map(r=>({id:r.id,score:r.score,completedAt:r.completed_at,packVersion:r.pack_version,stale:Boolean(r.pack_updated_at&&new Date(pack.updated_at)>new Date(r.pack_updated_at))}))};
});
// Hand the pack back to the design assistant: the developer assistant tests it again and the two go through the findings. Staff only.
app.post('/v1/admin/products/:id/tech-pack/loop',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  if(!UUID_RE.test(String(req.params.id)))return reply.code(404).send({error:'Product not found'});
  if(!aiEnabled())return reply.code(503).send({error:'This needs the assistant: add ANTHROPIC_API_KEY to the service'});
  if(process.env.BUILD_LOOP==='off')return reply.code(503).send({error:'The assistants\' exchange is switched off (BUILD_LOOP=off)'});
  const row=(await pool.query('select id,published_at from tech_packs where product_id=$1',[req.params.id])).rows[0];if(!row)return reply.code(404).send({error:'Save the tech pack first'});
  if(row.published_at)return reply.code(409).send({error:'This version is published. The assistants only work on drafts.'});
  const r=await startLoop(row.id,{trigger:'manual',actor:req.auth.sub});
  if(r.limited)return reply.code(429).send({error:`That is ${r.limit} hand-backs on this product today. Try again tomorrow.`});
  if(r.skipped==='running')return reply.code(409).send({error:'The assistants are already working on this pack',id:r.id});
  return reply.code(202).send({started:true,id:r.id});
});
// Undo what the design assistant changed: all of it, or one change. A field someone edited since keeps its new value.
app.post('/v1/admin/tech-pack-loops/:id/undo',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  if(!UUID_RE.test(String(req.params.id)))return reply.code(404).send({error:'Not found'});
  const L=(await pool.query('select * from tech_pack_loops where id=$1',[req.params.id])).rows[0];if(!L)return reply.code(404).send({error:'Not found'});
  const only=req.body?.changeId?String(req.body.changeId):null,todo=(L.changes||[]).filter(c=>!c.undone&&(!only||c.id===only));
  if(!todo.length)return reply.code(409).send({error:'Nothing left to undo'});
  const pk=(await pool.query('select id,product_id,client_id,published_at,initiated_by,data from tech_packs where id=$1',[L.tech_pack_id])).rows[0];
  if(!pk||pk.published_at)return reply.code(409).send({error:'This version is published, so its fields are locked'});
  const back=revertChanges(pk.data,todo),done=new Set(back.reverted.map(c=>c.id));
  if(!done.size)return reply.code(409).send({error:'Those fields have been edited since, so they were left as they are'});
  await pool.query('update tech_packs set data=$2 where id=$1',[pk.id,back.pack]);if(pk.initiated_by==='client')await syncCardQuietly(pk.product_id,back.pack);
  await pool.query('update tech_pack_loops set changes=$2 where id=$1',[L.id,JSON.stringify((L.changes||[]).map(c=>done.has(c.id)?{...c,undone:true}:c))]);
  await loopSay(L.id,{agent:'system',kind:'undo',text:`Undone: ${back.reverted.map(c=>c.label).join(', ')}.`});
  await pool.query(`insert into activities(client_id,product_id,actor_id,type,summary,metadata) values($1,$2,$3,'tech-pack',$4,$5)`,[pk.client_id,pk.product_id,req.auth.sub,`Staff undid ${back.reverted.length} change${back.reverted.length===1?'':'s'} the design assistant made`,{techPackId:pk.id,loopId:L.id}]).catch(()=>{});
  return {loop:loopView((await pool.query('select * from tech_pack_loops where id=$1',[L.id])).rows[0]),reverted:back.reverted.length,kept:back.kept.length};
});
app.post('/v1/admin/products/:id/tech-pack/check',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  if(!UUID_RE.test(String(req.params.id)))return reply.code(404).send({error:'Product not found'});
  if(!aiEnabled())return reply.code(503).send({error:'The spec check needs the assistant: add ANTHROPIC_API_KEY to the service'});
  const row=(await pool.query('select id,product_id,client_id,version,updated_at from tech_packs where product_id=$1',[req.params.id])).rows[0];if(!row)return reply.code(404).send({error:'Save the tech pack before checking it'});
  const r=await startSpecCheck(row,{trigger:'manual',actor:req.auth.sub});
  if(r.limited)return reply.code(429).send({error:`That is ${r.limit} checks on this product today. Try again tomorrow, or wait for the next change to the pack.`});
  return reply.code(202).send({started:true,id:r.id||null,already:Boolean(r.already)});
});
// ---- The hero image: the photo redrawn clean by an image model (the photo goes in as the reference), best of several, approved by a person. ----
const HERO_PER_PRODUCT_DAY=Number(process.env.HERO_PER_PRODUCT_DAY)||4,heroDir=()=>join(uploadDir,'heroes');
const photoHash=photo=>createHash('sha1').update(String(photo||'').slice(0,200000)).digest('hex');
// A daily limit on the packs that get the full automatic studio (reference picture, colourways, 3D shape): each costs real image and 3D credits, and a busy fair
// must not run the bill up unseen. Packs over the limit still get their draft and exchange; staff are told once a day and can run the studio by hand.
const STUDIO_DAILY_PACKS=()=>{const n=Number(process.env.STUDIO_DAILY_PACKS);return Number.isFinite(n)&&process.env.STUDIO_DAILY_PACKS!==undefined&&process.env.STUDIO_DAILY_PACKS!==''?Math.max(0,Math.floor(n)):30};
async function studioToday(){return {used:Number((await pool.query(`select count(distinct tech_pack_id)::int n from tech_pack_heroes where trigger='auto' and created_at>now()-interval '24 hours'`)).rows[0].n),cap:STUDIO_DAILY_PACKS()}}
async function studioCapReached(){
  const t=await studioToday();if(t.used<t.cap)return false;
  const told=(await pool.query(`select 1 from notifications n join clients c on c.id=n.client_id where n.type='studio-cap' and n.created_at>now()-interval '24 hours' and c.slug='future-basics' limit 1`)).rows[0];
  if(!told){const fb=(await pool.query(`select id from clients where slug='future-basics'`)).rows[0];
    if(fb)await pool.query(`insert into notifications(client_id,type,title,entity_type,entity_id) values($1,'studio-cap',$2,'platform',null)`,[fb.id,`Automatic studio limit reached: ${t.used} packs in 24 hours (limit ${t.cap}). New packs wait for their reference picture. Raise STUDIO_DAILY_PACKS or press Make hero image on a pack.`]).catch(()=>{});
    await notifyStaff('Automatic studio limit reached',`<p>${t.used} packs have had the full automatic studio in the last 24 hours (the limit is ${t.cap}).</p><p>New packs still get their draft and exchange; their reference picture waits. Raise <code>STUDIO_DAILY_PACKS</code> on Railway, or open a pack and press <strong>Make hero image</strong>.</p>`).catch(()=>{})}
  return true;
}
async function startHero(row,{actor=null,trigger='manual'}={}){
  const cfg=heroConfig();
  if(!cfg.configured)return {unavailable:cfg.provider==='off'?'The hero image is switched off (HERO_DISABLED).':'No image model is connected: add OPENAI_API_KEY to the service.'};
  const photo=packPhotos(row.data)[0];if(!photo)return {noPhoto:true};
  const open=(await pool.query(`select id from tech_pack_heroes where tech_pack_id=$1 and status='generating' and created_at>now()-interval '12 minutes' limit 1`,[row.id])).rows[0];
  if(open)return {already:true,id:open.id};
  const n=Number((await pool.query(`select count(*)::int n from tech_pack_heroes where product_id=$1 and created_at>now()-interval '24 hours'`,[row.product_id])).rows[0].n);
  if(n>=HERO_PER_PRODUCT_DAY)return {limited:`That is ${HERO_PER_PRODUCT_DAY} hero images on this product today. Try again tomorrow.`};
  const made=(await pool.query(`insert into tech_pack_heroes(tech_pack_id,product_id,client_id,provider,model,source_hash,trigger,requested_by) values($1,$2,$3,$4,$5,$6,$7,$8) returning id`,[row.id,row.product_id,row.client_id,cfg.provider,cfg.model||null,photoHash(photo),trigger,actor])).rows[0];
  return {id:made.id};
}
// Makes the candidates, picks the most faithful, saves them. Never throws: a failure is written on the row.
async function runHero(id){
  const h=(await pool.query('select h.*,tp.data,p.title from tech_pack_heroes h join tech_packs tp on tp.id=h.tech_pack_id join products p on p.id=h.product_id where h.id=$1',[id])).rows[0];
  if(!h||h.status!=='generating')return;
  try{
    const photos=packPhotos(h.data),photo=photos[0],pack=normalizeTechPack(h.data);
    // measured on the cut-out when the draft made one (a clean backdrop), else on the photo
    const cut=pack.sketches.find(sk=>sk.image&&/^cutout-/.test(String(sk.id||'')))?.image;
    const measured=cut?await measureColours(cut):[]; // no clean cut-out, no photo palette: the colour penalty is skipped rather than measured on a busy backdrop
    const cands=await heroCandidates({photos,meta:{title:h.title,category:pack.style.category}});
    const pick=await pickHero({photo,candidates:cands,photoPalette:measured});
    await mkdir(heroDir(),{recursive:true});
    const out=[],bufs=[];for(let i=0;i<cands.length;i++){const file=`${id}-${i}.jpg`;await writeFile(join(heroDir(),file),cands[i].buffer);bufs.push(cands[i].buffer);out.push({file,score:pick.scores[i].score,drift:pick.scores[i].drift,issues:pick.scores[i].issues,total:pick.scores[i].total})}
    let best=pick.best;
    // When the customer's own pack is being built, a try that is not good enough is not handed on: the best one is corrected against the photo, up to a couple of times, and the correction competes with the tries.
    if(h.trigger==='auto'){
      for(let round=0;round<HERO_REFINE_ROUNDS()&&out[best].total<HERO_APPROVE_MIN();round++){
        try{
          const r=await refineHero({photos,best:bufs[best],issues:out[best].issues,meta:{title:h.title,category:pack.style.category}}),p2=await pickHero({photo,candidates:[{buffer:r.buffer}],photoPalette:measured}),i=out.length,file=`${id}-${i}.jpg`;
          await writeFile(join(heroDir(),file),r.buffer);bufs.push(r.buffer);out.push({file,score:p2.scores[0].score,drift:p2.scores[0].drift,issues:p2.scores[0].issues,total:p2.scores[0].total,refined:true});
          if(out[i].total>out[best].total)best=i;
        }catch(e){app.log.warn({err:String(e.message||e).slice(0,200),heroId:id},'hero refinement failed');break}
      }
    }
    // a new hero replaces the earlier ones: it needs its own approval
    await pool.query(`update tech_pack_heroes set status='superseded' where tech_pack_id=$1 and id<>$2 and status in ('ready','approved')`,[h.tech_pack_id,id]);
    await pool.query(`update tech_pack_heroes set status='ready',measured=$2,candidates=$3,chosen=$4,completed_at=now() where id=$1`,[id,JSON.stringify(measured),JSON.stringify(out),best]);
    await pool.query(`insert into activities(client_id,product_id,type,summary,metadata) values($1,$2,'tech-pack',$3,$4)`,[h.client_id,h.product_id,`Hero image made for ${h.title} from the photo (${out[best].total}/100 faithful), waiting for approval`,{techPackId:h.tech_pack_id,heroId:id}]).catch(()=>{});
    // good enough on its own: approved without waiting for a person (staff can still replace it); below the bar it waits for one
    if(h.trigger==='auto'&&process.env.HERO_AUTO_APPROVE!=='off'&&out[best].total>=HERO_APPROVE_MIN())await approveHero({...h,id,title:h.title},{actor:null,auto:true,followUps:false});
  }catch(e){
    app.log.warn({err:String(e.message||e).slice(0,300),heroId:id},'hero image failed');
    await pool.query(`update tech_pack_heroes set status='failed',error=$2,completed_at=now() where id=$1`,[id,checkErrorText(e).replace(/\(Anthropic\)/,'')]).catch(()=>{});
  }
}
// The hero the rest of the pipeline starts from: the approved one, else the newest unapproved one.
async function currentHero(packId){
  return (await pool.query(`select * from tech_pack_heroes where tech_pack_id=$1 and status in ('approved','ready') order by (status='approved') desc,created_at desc limit 1`,[packId])).rows[0]||null;
}
const heroBuffer=h=>readFile(join(heroDir(),h.candidates[h.chosen]?.file||`${h.id}-0.jpg`));
async function heroView(h){
  if(!h)return null;
  const c=h.candidates||[],cur=c[h.chosen];let image=null;const alts=[];
  if(h.status==='ready'||h.status==='approved'){
    try{image=await heroThumb(await heroBuffer(h))}catch{}
    for(let i=0;i<c.length;i++){try{alts.push({index:i,score:c[i].score,drift:c[i].drift,issues:c[i].issues,total:c[i].total,thumb:await heroThumb(await readFile(join(heroDir(),c[i].file)),460,80)})}catch{alts.push({index:i,score:c[i].score,drift:c[i].drift,issues:c[i].issues,total:c[i].total,thumb:null})}}
  }
  return {id:h.id,status:h.status,provider:h.provider,model:h.model,chosen:h.chosen,score:cur?.total??null,drift:cur?.drift??null,issues:cur?.issues||'',image,candidates:alts,measured:h.measured||[],createdAt:h.created_at,completedAt:h.completed_at,approvedAt:h.approved_at,auto:Boolean(h.auto_approved),sharedAt:h.shared_at,error:h.error||null,progressing:h.status==='generating'};
}
app.post('/v1/admin/products/:id/tech-pack/hero',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  if(!UUID_RE.test(String(req.params.id)))return reply.code(404).send({error:'Product not found'});
  const row=(await pool.query('select id,product_id,client_id,data from tech_packs where product_id=$1',[req.params.id])).rows[0];if(!row)return reply.code(404).send({error:'Save the tech pack first'});
  const r=await startHero(row,{actor:req.auth.sub});
  if(r.unavailable)return reply.code(503).send({error:r.unavailable});
  if(r.noPhoto)return reply.code(400).send({error:'Add a photo first: the hero image is made from it.'});
  if(r.limited)return reply.code(429).send({error:r.limited});
  if(r.already)return reply.code(409).send({error:'A hero image is already being made for this pack',id:r.id});
  setImmediate(()=>runHero(r.id));
  return reply.code(202).send({started:true,id:r.id});
});
// Approving a hero: it becomes the picture everything else starts from. followUps: also start what waits on it (the colourway pictures, and the 3D model when the exchange has already passed).
// Once a hero image is approved it becomes the picture the callouts are shown on: each callout is found again on the hero (the same locate step the first draft
// uses) and its detail picture is cut from the hero. The original photo, the callouts' text and their numbers are not touched, so acknowledgements and the
// learning record stay as they were; the hero positions sit beside the original ones (hx, hy, hphoto) and a sketch with a hero shows those.
async function placeCalloutsOnHero(h){
  try{
    const row=(await pool.query('select id,data from tech_packs where id=$1',[h.tech_pack_id])).rows[0];if(!row)return false;
    const pack=normalizeTechPack(row.data),sk=pack.sketches.find(x=>x.callouts.length&&!/^cutout-/.test(String(x.id||'')));if(!sk)return false;
    const image=await heroThumb(await heroBuffer(h),1400,82);
    const points=await locateCallouts(image,sk.callouts.map(c=>c.label||c.spec||'detail'));
    const at=new Map(points.map(p=>[p.i,p]));if(at.size<Math.ceil(sk.callouts.length/2))return false; // could not find most of them: leave the photo view as it is
    const placed=new Map();
    for(const [i,c] of sk.callouts.entries()){const p=at.get(i);if(!p)continue;let hphoto='';try{hphoto=await calloutCrop(image,p.x,p.y)}catch{}placed.set(c.n,{hx:p.x,hy:p.y,hphoto})}
    // apply to whatever the pack is now (it may have been edited while the picture was being read), without touching updated_at: this is display only
    const cur=(await pool.query('select data from tech_packs where id=$1',[row.id])).rows[0].data,data=normalizeTechPack(cur),t=data.sketches.find(x=>x.id===sk.id);if(!t)return false;
    t.hero={id:String(h.id).replace(/-/g,'').slice(0,16),image};
    for(const c of t.callouts){const v=placed.get(c.n);if(v){c.hx=v.hx;c.hy=v.hy;c.hphoto=v.hphoto}else{c.hx=null;c.hy=null;c.hphoto=''}}
    await pool.query('update tech_packs set data=$2 where id=$1',[row.id,data]);
    await pool.query(`insert into activities(client_id,product_id,type,summary,metadata) values($1,$2,'tech-pack',$3,$4)`,[h.client_id,h.product_id,`Callouts placed on the hero image for ${h.title||'the product'} (${placed.size} of ${sk.callouts.length})`,{techPackId:row.id,heroId:h.id}]).catch(()=>{});
    return true;
  }catch(e){app.log.warn({err:e.message,heroId:h.id},'callouts not placed on the hero image');return false}
}
async function approveHero(h,{actor=null,auto=false,followUps=true}={}){
  await pool.query(`update tech_pack_heroes set status='superseded' where tech_pack_id=$1 and id<>$2 and status='approved'`,[h.tech_pack_id,h.id]);
  await pool.query(`update tech_pack_heroes set status='approved',approved_by=$2,approved_at=now(),auto_approved=$3 where id=$1`,[h.id,actor,auto]);
  await pool.query(`insert into activities(client_id,product_id,actor_id,type,summary,metadata) values($1,$2,$3,'tech-pack',$4,$5)`,[h.client_id,h.product_id,actor,auto?`Hero image approved automatically for ${h.title}`:`Hero image approved for ${h.title}`,{techPackId:h.tech_pack_id,heroId:h.id,auto}]).catch(()=>{});
  await placeCalloutsOnHero(h);
  // the picture a factory is missing (the other side of a shoe, the back of a garment) is drawn from the hero that just passed (VIEWS_AUTO=off leaves that to the button)
  if(process.env.VIEWS_AUTO!=='off'&&heroConfig().configured){
    const row=(await pool.query('select id,product_id,client_id,data from tech_packs where id=$1',[h.tech_pack_id])).rows[0];
    if(row)startViews(row,{actor,trigger:auto?'auto':'hero'}).then(r=>{if(r.id&&!r.already)setImmediate(()=>runViews(r.id))}).catch(()=>{});
  }
  if(!followUps)return;
  // with a hero a person has signed off, the colourway pictures are drawn from it, part by part (CW_AUTO=off leaves that to the button)
  if(process.env.CW_AUTO!=='off'&&cwOn()){
    const row=(await pool.query('select id,product_id,client_id,data from tech_packs where id=$1',[h.tech_pack_id])).rows[0];
    if(row)startColourways(row,{actor,trigger:'hero'}).then(r=>{if(r.id&&!r.already)setImmediate(()=>runColourways(r.id))}).catch(()=>{});
  }
  // the exchange may already have passed while it waited for this: now the 3D model can start
  if(process.env.MESH_AUTO!=='off'&&meshConfig().configured){
    const lp=(await pool.query(`select outcome,final_check_id from tech_pack_loops where tech_pack_id=$1 and status='done' order by created_at desc limit 1`,[h.tech_pack_id])).rows[0];
    const have=Number((await pool.query(`select count(*)::int n from tech_pack_models where tech_pack_id=$1 and status in ('running','done')`,[h.tech_pack_id])).rows[0].n);
    if(lp?.outcome==='passed'&&lp.final_check_id&&!have){const row=(await pool.query('select id,product_id,client_id,version,data,updated_at from tech_packs where id=$1',[h.tech_pack_id])).rows[0];if(row)startModel(row,{actor,source:'hero'}).catch(()=>{})}
  }
}
app.post('/v1/admin/tech-pack-heroes/:id/approve',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  if(!UUID_RE.test(String(req.params.id)))return reply.code(404).send({error:'Not found'});
  const h=(await pool.query(`select h.*,p.title from tech_pack_heroes h join products p on p.id=h.product_id where h.id=$1`,[req.params.id])).rows[0];if(!h)return reply.code(404).send({error:'Not found'});
  if(!['ready','approved'].includes(h.status))return reply.code(409).send({error:'This hero image is not ready to approve'});
  await approveHero(h,{actor:req.auth.sub});
  return {approved:true};
});
// For a hero approved before callouts were placed on it (or after the callouts changed): do it now.
app.post('/v1/admin/tech-pack-heroes/:id/place-callouts',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  if(!UUID_RE.test(String(req.params.id)))return reply.code(404).send({error:'Not found'});
  const h=(await pool.query(`select h.*,p.title from tech_pack_heroes h join products p on p.id=h.product_id where h.id=$1`,[req.params.id])).rows[0];if(!h)return reply.code(404).send({error:'Not found'});
  if(h.status!=='approved')return reply.code(409).send({error:'Approve the hero image first: the callouts are placed on the approved one'});
  const placed=await placeCalloutsOnHero(h);
  return placed?{placed:true}:reply.code(409).send({error:'The callouts could not be found on this picture. They stay on the photo.'});
});
app.post('/v1/admin/tech-pack-heroes/:id/adopt',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  if(!UUID_RE.test(String(req.params.id)))return reply.code(404).send({error:'Not found'});
  const h=(await pool.query('select * from tech_pack_heroes where id=$1',[req.params.id])).rows[0];if(!h)return reply.code(404).send({error:'Not found'});
  if(!['ready','approved'].includes(h.status))return reply.code(409).send({error:'There is no hero image to add to yet'});
  const c=UUID_RE.test(String(req.body?.checkId||''))?(await pool.query(`select * from tech_pack_checks where id=$1 and product_id=$2 and status='done'`,[req.body.checkId,h.product_id])).rows[0]:null,r=c?.renders?.[0];
  if(!r)return reply.code(404).send({error:'That render is not available'});
  let buf;try{buf=await readFile(join(checkDir(),r.file))}catch{return reply.code(404).send({error:'The render file is missing. Run the check again.'})}
  const cands=h.candidates||[],i=cands.length,file=`${h.id}-${i}.jpg`;
  await mkdir(heroDir(),{recursive:true});await writeFile(join(heroDir(),file),buf);
  cands.push({file,score:c.score,drift:null,issues:'None: this is the spec-check render, picked by staff',total:c.score,fromCheck:c.id});
  await pool.query(`update tech_pack_heroes set candidates=$2,chosen=$3,status='ready',approved_by=null,approved_at=null where id=$1`,[h.id,JSON.stringify(cands),i]); // a different picture needs approving again
  return {chosen:i};
});
app.post('/v1/admin/tech-pack-heroes/:id/choose',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  if(!UUID_RE.test(String(req.params.id)))return reply.code(404).send({error:'Not found'});
  const h=(await pool.query('select * from tech_pack_heroes where id=$1',[req.params.id])).rows[0];if(!h)return reply.code(404).send({error:'Not found'});
  const i=Number(req.body?.index);if(!['ready','approved'].includes(h.status)||!Number.isInteger(i)||!h.candidates[i])return reply.code(400).send({error:'Pick one of the candidates shown'});
  await pool.query(`update tech_pack_heroes set chosen=$2,status='ready',approved_by=null,approved_at=null where id=$1`,[h.id,i]); // a different picture needs approving again
  return {chosen:i};
});

// ---- Colourway pictures, made by labelled panel: the product is broken up into its parts, each part gets a colour per colourway, the image model draws it
// from the approved hero, and a vision check compares it with the plan. Runs in the background; every finished picture is saved onto the pack as it lands. ----
const CW_PER_PRODUCT_DAY=Number(process.env.CW_PER_PRODUCT_DAY)||4,CW_STALE_MS=25*60*1000;
const cwOn=()=>heroConfig().configured;
async function startColourways(row,{actor=null,trigger='manual'}={}){
  const cfg=heroConfig();
  if(!cfg.configured)return {unavailable:cfg.provider==='off'?'Colourway pictures are switched off (HERO_DISABLED).':'No image model is connected: add OPENAI_API_KEY to the service.'};
  const pack=normalizeTechPack(row.data);
  if(!pack.colorways.some(c=>c.swatch))return {noColourways:true};
  if(!packPhotos(row.data)[0]&&!pack.sketches.some(sk=>sk.image))return {noPhoto:true};
  const open=(await pool.query(`select id from tech_pack_colourways where tech_pack_id=$1 and status='running' and created_at>now()-interval '25 minutes' limit 1`,[row.id])).rows[0];
  if(open)return {already:true,id:open.id};
  const n=Number((await pool.query(`select count(*)::int n from tech_pack_colourways where product_id=$1 and created_at>now()-interval '24 hours'`,[row.product_id])).rows[0].n);
  if(n>=CW_PER_PRODUCT_DAY)return {limited:`That is ${CW_PER_PRODUCT_DAY} colourway runs on this product today. Try again tomorrow.`};
  const made=(await pool.query(`insert into tech_pack_colourways(tech_pack_id,product_id,client_id,trigger,requested_by) values($1,$2,$3,$4,$5) returning id`,[row.id,row.product_id,row.client_id,trigger,actor])).rows[0];
  return {id:made.id};
}
// The picture the colourways are drawn from: the approved hero, else the hero waiting for approval, else the clean cut-out, else the photo.
async function colourwayReference(row,pack){
  const hero=await currentHero(row.tech_pack_id||row.id);
  if(hero){try{return {buffer:await heroBuffer(hero),from:hero.status==='approved'?'the approved hero image':'the hero image (not yet approved)'}}catch{}}
  const dataUrl=pack.sketches.find(sk=>sk.image&&/^cutout-/.test(String(sk.id||'')))?.image,from=dataUrl?'the cut-out of the photo':'the photo',url=dataUrl||packPhotos(row.data)[0],m=/^data:image\/[a-z+]+;base64,(.+)$/i.exec(String(url||''));
  return m?{buffer:Buffer.from(m[1],'base64'),from}:null;
}
// Saves one finished picture (and the parts list) onto the pack. The pack's edit time is left alone: a picture arriving must not make the spec check look out of date.
async function saveColourwayTile(packId,tile,parts,{note}){
  const c=await pool.connect();
  try{
    await c.query('begin');const cur=(await c.query('select data from tech_packs where id=$1 for update',[packId])).rows[0];if(!cur){await c.query('rollback');return}
    const data=normalizeTechPack(cur.data);
    data.parts=parts;
    const own=data.renderings.filter(r=>!/^cw-/.test(String(r.id||''))),old=data.renderings.filter(r=>/^cw-/.test(String(r.id||''))&&r.parts?.length&&r.id!==tile.id);
    data.renderings=[...own,...old,{id:tile.id,name:`Colourway — ${tile.name}`,note,image:`data:image/jpeg;base64,${tile.buffer.toString('base64')}`,parts:tile.parts}].slice(0,6);
    await c.query('update tech_packs set data=$2 where id=$1',[packId,normalizeTechPack(data)]);await c.query('commit');
  }catch(e){await c.query('rollback').catch(()=>{});throw e}finally{c.release()}
}
async function runColourways(id){
  const j=(await pool.query('select j.*,tp.data,p.title from tech_pack_colourways j join tech_packs tp on tp.id=j.tech_pack_id join products p on p.id=j.product_id where j.id=$1',[id])).rows[0];
  if(!j||j.status!=='running')return;
  const step=async progress=>{await pool.query('update tech_pack_colourways set progress=$2 where id=$1',[id,JSON.stringify(progress)]).catch(()=>{})};
  try{
    const pack=normalizeTechPack(j.data),ref=await colourwayReference(j,pack);if(!ref)throw new Error('There is no picture to draw the colourways from.');
    await pool.query('update tech_pack_colourways set reference=$2 where id=$1',[id,ref.from]);
    const note=`Drawn from ${ref.from} · each part coloured as listed · concept visual, not a factory spec`;
    const out=await makeColourways({reference:ref.buffer,colourways:pack.colorways,meta:{title:j.title,category:pack.style.category},onStep:step,onTile:(tile,parts)=>saveColourwayTile(j.tech_pack_id,tile,parts,{note})});
    // the pack may carry the parts even when no tile passed: staff can still read the breakdown
    if(!out.tiles.length&&out.parts?.length){const c=await pool.connect();try{const cur=(await c.query('select data from tech_packs where id=$1',[j.tech_pack_id])).rows[0];if(cur){const d=normalizeTechPack(cur.data);d.parts=out.parts;await c.query('update tech_packs set data=$2 where id=$1',[j.tech_pack_id,normalizeTechPack(d)])}}finally{c.release()}}
    await pool.query(`update tech_pack_colourways set status='done',made=$2,skipped=$3,progress='{}'::jsonb,completed_at=now() where id=$1`,[id,out.tiles.length,JSON.stringify(out.skipped)]);
    await pool.query(`insert into activities(client_id,product_id,type,summary,metadata) values($1,$2,'tech-pack',$3,$4)`,[j.client_id,j.product_id,`Colourway pictures drawn for ${j.title} by labelled part: ${out.tiles.length} made${out.skipped.length?`, ${out.skipped.length} skipped`:''}`,{techPackId:j.tech_pack_id,colourwayRunId:id}]).catch(()=>{});
  }catch(e){
    app.log.warn({err:String(e.message||e).slice(0,300),colourwayRunId:id},'colourway pictures failed');
    await pool.query(`update tech_pack_colourways set status='failed',error=$2,progress='{}'::jsonb,completed_at=now() where id=$1`,[id,checkErrorText(e).replace(/\(Anthropic\)/,'')]).catch(()=>{});
  }
}
function colourwayView(r){
  if(!r)return null;
  const stale=r.status==='running'&&Date.now()-new Date(r.created_at)>CW_STALE_MS;
  return {id:r.id,status:stale?'failed':r.status,progress:r.progress||{},made:r.made,skipped:r.skipped||[],reference:r.reference||null,error:stale?'It took too long and was stopped. Try again.':r.error||null,createdAt:r.created_at,completedAt:r.completed_at,running:r.status==='running'&&!stale};
}
const latestColourways=async packId=>colourwayView((await pool.query('select * from tech_pack_colourways where tech_pack_id=$1 order by created_at desc limit 1',[packId])).rows[0]);
// ---- The other views, drawn from the approved hero image (views.js): starts by itself when a hero is approved and a mockup view is missing; the button asks again. ----
const VIEWS_PER_PRODUCT_DAY=Number(process.env.VIEWS_PER_PRODUCT_DAY)||4,VIEWS_STALE_MS=15*60*1000;
async function startViews(row,{actor=null,trigger='manual'}={}){
  const cfg=heroConfig();
  if(!cfg.configured)return {unavailable:cfg.provider==='off'?'Drawing views is switched off (HERO_DISABLED).':'No image model is connected: add OPENAI_API_KEY to the service.'};
  const hero=(await pool.query(`select id from tech_pack_heroes where tech_pack_id=$1 and status='approved' order by approved_at desc nulls last limit 1`,[row.id])).rows[0];
  if(!hero)return {noHero:true};
  const wanted=missingViews(row.data);if(!wanted.length)return {nothingMissing:true};
  const open=(await pool.query(`select id from tech_pack_views where tech_pack_id=$1 and status='running' and created_at>now()-interval '15 minutes' limit 1`,[row.id])).rows[0];
  if(open)return {already:true,id:open.id};
  const n=Number((await pool.query(`select count(*)::int n from tech_pack_views where product_id=$1 and created_at>now()-interval '24 hours'`,[row.product_id])).rows[0].n);
  if(n>=VIEWS_PER_PRODUCT_DAY)return {limited:`That is ${VIEWS_PER_PRODUCT_DAY} runs of drawing views on this product today. Try again tomorrow.`};
  const made=(await pool.query(`insert into tech_pack_views(tech_pack_id,product_id,client_id,hero_id,trigger,requested_by,wanted) values($1,$2,$3,$4,$5,$6,$7) returning id`,[row.id,row.product_id,row.client_id,hero.id,trigger,actor,wanted])).rows[0];
  return {id:made.id,wanted};
}
// Saves one finished view onto the pack right away. The pack's edit time is left alone, as for colourways: a picture arriving is not an edit and must not make the spec check look out of date.
async function saveDrawnView(packId,sketch){
  const c=await pool.connect();
  try{
    await c.query('begin');const cur=(await c.query('select data from tech_packs where id=$1 for update',[packId])).rows[0];if(!cur){await c.query('rollback');return false}
    const data=normalizeTechPack(cur.data),r=placeViews(data,[sketch]);
    if(r.added.length)await c.query('update tech_packs set data=$2 where id=$1',[packId,normalizeTechPack(r.pack)]);
    await c.query('commit');return r.added.length>0;
  }catch(e){await c.query('rollback').catch(()=>{});throw e}finally{c.release()}
}
async function runViews(id){
  const j=(await pool.query('select j.*,tp.data,p.title from tech_pack_views j join tech_packs tp on tp.id=j.tech_pack_id join products p on p.id=j.product_id where j.id=$1',[id])).rows[0];
  if(!j||j.status!=='running')return;
  try{
    const pack=normalizeTechPack(j.data),hero=(await pool.query('select * from tech_pack_heroes where id=$1',[j.hero_id])).rows[0];if(!hero)throw new Error('The approved hero image is gone.');
    const heroBuf=await heroBuffer(hero),photo=packPhotos(j.data)[0]||null,kept=[];
    const out=await makeViews({hero:heroBuf,photo,views:viewsToDraw(j.wanted),meta:{title:j.title,category:pack.style.category},onView:async m=>{
      const sk=await viewSketch(m,j.hero_id);if(await saveDrawnView(j.tech_pack_id,sk))kept.push(m.view);
    }});
    // a view request from staff clears itself once the pictures are there (the payload only counts views that are still missing)
    await pool.query(`update tech_pack_views set status='done',made_views=$2,skipped=$3,completed_at=now() where id=$1`,[id,kept,JSON.stringify(out.skipped)]);
    const names=kept.join(' and ');
    await pool.query(`insert into activities(client_id,product_id,type,summary,metadata) values($1,$2,'tech-pack',$3,$4)`,[j.client_id,j.product_id,kept.length?`Drew the ${names} ${kept.length>1?'views':'view'} of ${j.title} from the approved hero image${out.skipped.length?`, ${out.skipped.length} not good enough to add`:''}`:`Could not draw the missing views of ${j.title} well enough to add them`,{techPackId:j.tech_pack_id,viewsRunId:id,skipped:out.skipped}]).catch(()=>{});
  }catch(e){
    app.log.warn({err:String(e.message||e).slice(0,300),viewsRunId:id},'drawing the views failed');
    await pool.query(`update tech_pack_views set status='failed',error=$2,completed_at=now() where id=$1`,[id,checkErrorText(e).replace(/\(Anthropic\)/,'')]).catch(()=>{});
  }
}
const viewsRunView=r=>{
  if(!r)return null;const stale=r.status==='running'&&Date.now()-new Date(r.created_at)>VIEWS_STALE_MS;
  return {id:r.id,status:stale?'failed':r.status,wanted:r.wanted||[],made:r.made_views||[],skipped:r.skipped||[],error:stale?'It took too long and was stopped. Try again.':r.error||null,running:r.status==='running'&&!stale,completedAt:r.completed_at,createdAt:r.created_at};
};
const latestViews=async packId=>viewsRunView((await pool.query('select * from tech_pack_views where tech_pack_id=$1 order by created_at desc limit 1',[packId])).rows[0]);
// A page that was open while a view arrived still holds the old pack: saving it must not wipe the view that landed in the last few minutes.
async function keepFreshViews(packId,data){
  if(!packId)return data;
  const r=(await pool.query(`select made_views from tech_pack_views where tech_pack_id=$1 and status='done' and completed_at>now()-interval '3 minutes' order by completed_at desc limit 1`,[packId])).rows[0];
  if(!r||!r.made_views?.length)return data;
  const cur=(await pool.query('select data from tech_packs where id=$1',[packId])).rows[0];if(!cur)return data;
  const lost=normalizeTechPack(cur.data).sketches.filter(s=>isDrawnView(s)&&r.made_views.includes(s.view)&&!data.sketches.some(x=>x.id===s.id)&&!data.sketches.some(x=>x.view===s.view&&x.image));
  if(lost.length)data.sketches=[...data.sketches,...lost].slice(0,12);
  return data;
}
const viewsPayload=async row=>({run:await latestViews(row.id),sketches:normalizeTechPack(row.data).sketches.filter(isDrawnView),missing:missingViews(row.data),hasHero:Boolean((await pool.query(`select 1 from tech_pack_heroes where tech_pack_id=$1 and status='approved' limit 1`,[row.id])).rows[0]),completeness:techPackCompleteness(normalizeTechPack(row.data))});
async function viewsStarted(reply,r,row){
  if(r.unavailable)return reply.code(503).send({error:r.unavailable});
  if(r.noHero)return reply.code(409).send({error:'Approve the hero image first: the other views are drawn from it.'});
  if(r.nothingMissing)return reply.code(409).send({error:'Both views are already in the pack'});
  if(r.limited)return reply.code(429).send({error:r.limited});
  if(r.already)return reply.code(409).send({error:'The views are already being drawn',id:r.id});
  setImmediate(()=>runViews(r.id));return reply.code(202).send({started:true,id:r.id,wanted:r.wanted});
}
app.get('/v1/admin/products/:id/tech-pack/views',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  if(!UUID_RE.test(String(req.params.id)))return reply.code(404).send({error:'Product not found'});
  const row=(await pool.query('select id,product_id,client_id,data from tech_packs where product_id=$1',[req.params.id])).rows[0];if(!row)return reply.code(404).send({error:'Tech pack not found'});
  return viewsPayload(row);
});
app.post('/v1/admin/products/:id/tech-pack/views',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  if(!UUID_RE.test(String(req.params.id)))return reply.code(404).send({error:'Product not found'});
  const row=(await pool.query('select id,product_id,client_id,data from tech_packs where product_id=$1',[req.params.id])).rows[0];if(!row)return reply.code(404).send({error:'Save the tech pack first'});
  return viewsStarted(reply,await startViews(row,{actor:req.auth.sub}),row);
});
app.get('/v1/products/:id/tech-pack/draft/views',{preHandler:authenticate},async(req,reply)=>{
  if(req.auth.role!=='client'||req.auth.preview)return reply.code(403).send({error:'Client drafts are edited from the client hub'});
  const row=await loadClientDraft(req.params.id,req.auth.clientId);if(!row)return reply.code(404).send({error:'Tech pack draft not found'});
  return viewsPayload(row);
});
app.post('/v1/products/:id/tech-pack/draft/views',{preHandler:authenticate},async(req,reply)=>{
  if(req.auth.role!=='client'||req.auth.preview)return reply.code(403).send({error:'Client drafts are edited from the client hub'});
  const row=await loadClientDraft(req.params.id,req.auth.clientId);if(!row)return reply.code(404).send({error:'Tech pack draft not found'});
  if(row.status!=='draft')return reply.code(409).send({error:'This tech pack has been submitted to Future Basics'});
  return viewsStarted(reply,await startViews(row,{actor:req.auth.sub,trigger:'client'}),row);
});
app.post('/v1/admin/products/:id/tech-pack/colourways',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  if(!UUID_RE.test(String(req.params.id)))return reply.code(404).send({error:'Product not found'});
  const row=(await pool.query('select id,product_id,client_id,data from tech_packs where product_id=$1',[req.params.id])).rows[0];if(!row)return reply.code(404).send({error:'Save the tech pack first'});
  if(!cwOn()){ // no image model: the older, flatter tiles (the photo recoloured), which are only fit for plain matte products
    const ctx=await loadAdminTechPack(req.params.id),data=normalizeTechPack(ctx.techPack.data),made=await colorwayTilesFor(data);if(made.error)return reply.code(400).send({error:made.error});
    data.renderings=made.renderings;const saved=(await pool.query(`update tech_packs set data=$2,updated_at=now() where id=$1 returning *`,[ctx.techPack.id,data])).rows[0];
    return {count:made.count,renderings:data.renderings,techPack:techPackPayload(saved)};
  }
  const r=await startColourways(row,{actor:req.auth.sub});
  if(r.unavailable)return reply.code(503).send({error:r.unavailable});
  if(r.noColourways)return reply.code(400).send({error:'Add at least one colourway with a colour first.'});
  if(r.noPhoto)return reply.code(400).send({error:'Add a photo first: the colourways are drawn from it.'});
  if(r.limited)return reply.code(429).send({error:r.limited});
  if(r.already)return reply.code(409).send({error:'The colourway pictures are already being drawn',id:r.id});
  setImmediate(()=>runColourways(r.id));
  return reply.code(202).send({started:true,id:r.id});
});
// Staff send work to the client's portal, whatever its score: it becomes a message from Future Basics in the client's project (with the picture or file attached), so it shows in their hub and they are notified.
// Sources: a hero picture or a spec-check render (pictures), the 3D shape (preview picture and the STL file), the factory quotations side by side (factories are Factory A, B... unless staff say to show names), and a link to the tech pack.
app.post('/v1/admin/products/:id/tech-pack/share-render',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  if(!UUID_RE.test(String(req.params.id)))return reply.code(404).send({error:'Product not found'});
  const prod=(await pool.query('select id,title,client_id,project_id from products where id=$1',[req.params.id])).rows[0];if(!prod)return reply.code(404).send({error:'Product not found'});
  const project=prod.project_id?(await pool.query(`select id,client_id,name from projects where id=$1 and archived_at is null and status not in ('archive','archived')`,[prod.project_id])).rows[0]:null;
  if(!project)return reply.code(409).send({error:'This product is not in an active project yet. Put it in a project first: what you send is shared in the project\'s messages.'});
  const src=String(req.body?.source||''),itemId=String(req.body?.id||''),files=[]; // files: {buf,name,mime}
  let hero=null,label='',text='',sentence='';
  const slug=String(prod.title||'product').replace(/[^\w]+/g,'-').replace(/^-+|-+$/g,'').slice(0,40)||'product',fname=(l,ext)=>`${slug}-${l.replace(/[^\w]+/g,'-').replace(/^-+|-+$/g,'')}.${ext}`;
  const packUrl=`${clientHubUrl}/tech-packs/${prod.id}`;
  try{
    if(src==='hero'){
      hero=UUID_RE.test(itemId)?(await pool.query(`select * from tech_pack_heroes where id=$1 and product_id=$2 and status in ('ready','approved')`,[itemId,prod.id])).rows[0]:null;
      if(!hero)return reply.code(404).send({error:'That hero image is not available'});label='reference picture';files.push({buf:await heroBuffer(hero),name:fname(label,'jpg'),mime:'image/jpeg'});
    }else if(src==='check'){
      const c=UUID_RE.test(itemId)?(await pool.query(`select * from tech_pack_checks where id=$1 and product_id=$2 and status='done'`,[itemId,prod.id])).rows[0]:null,r=c?.renders?.[Number(req.body?.index)||0];
      if(!r)return reply.code(404).send({error:'That render is not available'});label=`render (${String(r.label||'').toLowerCase()||'view'})`;files.push({buf:await readFile(join(checkDir(),r.file)),name:fname(label,'jpg'),mime:'image/jpeg'});
    }else if(src==='model'){
      const m=(await pool.query(`select m.* from tech_pack_models m where m.product_id=$1 and m.status='done' and m.stl_file is not null order by m.created_at desc limit 1`,[prod.id])).rows[0];
      if(!m)return reply.code(404).send({error:'There is no 3D shape to send yet'});label='3D shape';
      if(m.thumb_file)files.push({buf:await readFile(join(meshDir(),m.thumb_file)),name:fname('3D-shape-preview','jpg'),mime:'image/jpeg'});
      const stl=await readFile(join(meshDir(),m.stl_file));if(stl.length<=25*1048576)files.push({buf:stl,name:fname('3D-shape','stl'),mime:'model/stl'});
      sentence=`A 3D shape of ${prod.title}, made from one picture to show the form. It is not to scale and the back is a best guess, so the tech pack's measurements decide the size. The preview is attached with the file you can open in any 3D viewer.`;
    }else if(src==='techpack'){
      const tp=(await pool.query('select version,published_at from tech_packs where product_id=$1',[prod.id])).rows[0];
      if(!tp?.published_at)return reply.code(409).send({error:'Publish the tech pack before sending it to the client'});label='tech pack';
      sentence=`The tech pack for ${prod.title} (version ${tp.version}) is ready for you to read and approve. Open it here: ${packUrl}`;
    }else if(src==='quotes'){
      const tp=(await pool.query('select id from tech_packs where product_id=$1',[prod.id])).rows[0];
      const quotes=tp?(await pool.query('select q.*,s.label share_label from factory_quotes q join tech_pack_shares s on s.id=q.share_id where q.tech_pack_id=$1 order by q.updated_at desc',[tp.id])).rows.map(q=>({...quoteRow(q),label:q.share_label})):[];
      if(!quotes.length)return reply.code(409).send({error:'No factory has quoted yet'});label='quotations';
      const qty=Math.max(1,Math.round(Number(req.body?.qty))||defaultCompareQty(quotes)),rows=compareQuotes(quotes,qty),names=req.body?.showNames===true,usd=n=>String(Math.round(n*100)/100);
      if(!rows.length)return reply.code(409).send({error:`No quotation prices at ${qty} units`});
      sentence=`Factory quotations for ${prod.title} at ${qty} units, cheapest first:\n`+rows.map((r,i)=>`${i+1}. ${names?(r.company||r.label):`Factory ${String.fromCharCode(65+i)}`}: ${r.currency} ${usd(r.atUnit)} per unit${r.moq?`, MOQ ${r.moq}`:''}${r.leadDays?`, ${r.leadDays} days to produce`:''}${r.sampleCost!=null?`, sample ${r.currency} ${usd(r.sampleCost)}`:''}${r.tooling?`, tooling ${r.currency} ${usd(r.tooling)}`:''}`).join('\n')+`\nPrices are as the factories quoted them, in their own currency. Tell us which one you would like to go ahead with.`;
    }else return reply.code(400).send({error:'Choose what to send: a picture, the 3D shape, the quotations or the tech pack'});
  }catch(e){if(e.code==='ENOENT')return reply.code(404).send({error:'The file is missing. Make it again.'});throw e}
  text=String(req.body?.message||'').trim().slice(0,1500)||sentence||`A work-in-progress ${label} of ${prod.title}. It is a concept to react to, not a final sample. Tell us what you would change.`;
  const msg=(await pool.query(`insert into project_messages(project_id,client_id,author_id,author_role,body) values($1,$2,$3,'admin',$4) returning *`,[project.id,project.client_id,req.auth.sub,text])).rows[0];
  const fileIds=[];
  for(const f of files){
    const storageName=`${randomBytes(18).toString('hex')}-${f.name}`;await writeFile(join(uploadDir,storageName),f.buf);
    fileIds.push((await pool.query(`insert into project_files(project_id,client_id,message_id,uploader_id,uploader_role,original_name,storage_name,mime_type,size_bytes) values($1,$2,$3,$4,'admin',$5,$6,$7,$8) returning id`,[project.id,project.client_id,msg.id,req.auth.sub,f.name,storageName,f.mime,f.buf.length])).rows[0].id);
  }
  await pool.query('update projects set updated_at=now() where id=$1',[project.id]);
  await pool.query(`insert into notifications(client_id,type,title,entity_type,entity_id) values($1,$2,$3,'project',$4)`,[project.client_id,files.length?'project-file':'project-message',files.length?(/^(reference picture|render)/.test(label)?`New picture in ${project.name}: ${files[0].name}`:`New ${label} in ${project.name}`):`New message in ${project.name}`,project.id]);
  await pool.query(`insert into activities(client_id,product_id,actor_id,type,summary,metadata) values($1,$2,$3,'tech-pack',$4,$5)`,[prod.client_id,prod.id,req.auth.sub,`Sent the ${label} of ${prod.title} to the client's portal`,{messageId:msg.id,fileIds,source:src}]).catch(()=>{});
  if(hero)await pool.query('update tech_pack_heroes set shared_at=now() where id=$1',[hero.id]);
  return reply.code(201).send({shared:true,messageId:msg.id,project:project.name,files:fileIds.length});
});

// ---- A 3D model (STL) from the client's photo, made by Meshy. Staff start it by hand: it costs credits and sends the photo to the vendor. ----
const MESH_PER_PRODUCT_DAY=Number(process.env.MESH_PER_PRODUCT_DAY)||3,MESH_PER_DAY=Number(process.env.MESH_PER_DAY)||20,MESH_GIVE_UP_MS=20*60*1000,meshDir=()=>join(uploadDir,'models'),meshPolls=new Set();
const meshPollMs=()=>Number(process.env.MESH_POLL_MS)||5000;
const MESH_MIN_SCORE=()=>Number(process.env.MESH_MIN_SCORE)||LOOP_THRESHOLD();
// The render the 3D model is made from: the developer assistant's drawing of the pack as it stands now (after the exchange), never an older pack.
async function modelSource(row,{checkId=null}={}){
  let c=null;
  if(checkId)c=(await pool.query(`select * from tech_pack_checks where id=$1 and tech_pack_id=$2 and status='done'`,[checkId,row.id])).rows[0];
  else{
    const lp=(await pool.query(`select final_check_id,finished_at from tech_pack_loops where tech_pack_id=$1 and status='done' and final_check_id is not null order by created_at desc limit 1`,[row.id])).rows[0];
    if(lp&&new Date(lp.finished_at)>=new Date(row.updated_at))c=(await pool.query(`select * from tech_pack_checks where id=$1 and status='done'`,[lp.final_check_id])).rows[0];
    if(!c)c=(await pool.query(`select * from tech_pack_checks where tech_pack_id=$1 and status='done' and pack_updated_at=$2 order by completed_at desc limit 1`,[row.id,row.updated_at])).rows[0];
  }
  if(!c)return {reason:'nocheck'};
  const first=(c.renders||[])[0];
  if(c.render_status!=='rendered'||!first)return {reason:'norender',check:c,score:c.score};
  return {check:c,score:c.score,verdict:c.verdict_label,file:join(checkDir(),first.file)};
}
// May the 3D model be made from the render? Only when the pack, as it stands, reads as the product in the photo.
async function modelGate(row,opts){
  const min=MESH_MIN_SCORE(),src=await modelSource(row,opts);
  const hero=await currentHero(row.id);if(hero&&hero.status!=='approved')return {ok:false,reason:'hero',min,message:'Approve the hero image first: the 3D model is made from a picture a person has signed off. Choosing a different try, or making new ones, takes the approval away, and a client saying yes in their hub is not the same as pressing Approve here.'};
  if(src.reason==='nocheck')return {ok:false,reason:'nocheck',min,message:'The pack has not been tested since it last changed. Run the spec check first: the 3D model is made from its render.'};
  if(src.reason==='norender')return {ok:false,reason:'norender',min,score:src.score,message:'The last check had no render (the image model is not connected, or the render failed), so there is nothing to make the 3D model from.'};
  if(src.verdict==='cannot-judge'||src.score<min)return {ok:false,reason:'score',min,score:src.score,checkId:src.check.id,message:`The pack does not look like the photo yet (${src.score}/100, it needs ${min}). Hand it back to the design assistant first, make the model from this render anyway, or make it straight from the client photo.`};
  return {ok:true,min,score:src.score,checkId:src.check.id};
}
// The 3D model can be made from the approved hero image (a person signed it off, and its own score is how faithful the redraw is to the client's photo), from a
// render of the written pack (scored on how well the pack reads as the product), or straight from the client's photo. Where a hero is approved it is used first.
const heroModelImage=async h=>photoForMesh('data:image/jpeg;base64,'+(await heroBuffer(h)).toString('base64'));
async function startModel(row,{actor=null,source='render',checkId=null,force=false}={}){
  const cfg=meshConfig();
  if(!cfg.configured)return {unavailable:cfg.provider==='off'?'The 3D step is switched off (MESH_DISABLED).':'No 3D service is connected: add MESHY_API_KEY to the service.'};
  let image,src=null,forced=false,heroScore=null;
  if(source==='hero'){
    const h=await currentHero(row.id);
    if(!h||h.status!=='approved')return {gated:'Approve the hero image first: the 3D model is made from a picture a person has signed off.',gate:{ok:false,reason:'hero'}};
    try{image=await heroModelImage(h)}catch{return {gated:'The hero image file is missing. Make the hero image again.',gate:{ok:false,reason:'nohero'}}}
    heroScore=h.candidates?.[h.chosen]?.total??null;
  }else if(source==='render'){
    // below the bar a person can still choose to make it (force): the render has to exist and the hero has to be approved, but the score is their call
    const gate=await modelGate(row,{checkId});if(!gate.ok&&!(force&&gate.reason==='score'))return {gated:gate.message,gate};
    forced=!gate.ok;src=await modelSource(row,{checkId:checkId||gate.checkId});
    try{image=await photoForMesh('data:image/jpeg;base64,'+(await readFile(src.file)).toString('base64'))}catch{return {gated:'The render file is missing. Run the spec check again.',gate:{ok:false,reason:'norender'}}}
  }else{
    const photo=packPhotos(row.data)[0];if(!photo)return {noPhoto:true};
    image=await photoForMesh(photo);
  }
  if(!image)return {noPhoto:true};
  const open=(await pool.query(`select id from tech_pack_models where product_id=$1 and status='running' and created_at>now()-interval '20 minutes' limit 1`,[row.product_id])).rows[0];
  if(open)return {already:true,id:open.id};
  const n=(await pool.query(`select count(*) filter(where product_id=$1)::int p,count(*)::int t from tech_pack_models where created_at>now()-interval '24 hours'`,[row.product_id])).rows[0];
  if(n.p>=MESH_PER_PRODUCT_DAY)return {limited:`That is ${MESH_PER_PRODUCT_DAY} 3D models on this product today. Try again tomorrow.`};
  if(n.t>=MESH_PER_DAY)return {limited:`The daily limit of ${MESH_PER_DAY} 3D models is used up. It resets tomorrow, or raise MESH_PER_DAY.`};
  const made=(await pool.query(`insert into tech_pack_models(tech_pack_id,product_id,client_id,provider,model,pack_version,requested_by,source,source_check_id,source_score,forced) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning id`,[row.id,row.product_id,row.client_id,cfg.provider,cfg.model,row.version||0,actor,source,src?src.check.id:null,src?src.score:heroScore,forced])).rows[0];
  try{const t=await startMesh({imageDataUrl:image,cfg});await pool.query('update tech_pack_models set task_id=$2 where id=$1',[made.id,t.taskId])}
  catch(e){await pool.query(`update tech_pack_models set status='failed',error=$2,completed_at=now() where id=$1`,[made.id,clipText(e.message,240)]);return {failed:clipText(e.message,240),id:made.id}}
  setImmediate(()=>followModel(made.id).catch(e=>app.log.warn({err:e.message,modelId:made.id},'3D model follow failed')));
  return {id:made.id};
}
// Watches one task until the service is done, then saves the files. Resumed by the recovery job after a restart.
async function followModel(id){
  if(meshPolls.has(id))return;meshPolls.add(id);
  try{
    let errors=0;
    for(;;){
      const m=(await pool.query('select * from tech_pack_models where id=$1',[id])).rows[0];if(!m||m.status!=='running'||!m.task_id)return;
      if(Date.now()-new Date(m.created_at)>MESH_GIVE_UP_MS){await pool.query(`update tech_pack_models set status='failed',error='The 3D service took too long. Try again.',completed_at=now() where id=$1`,[id]);return}
      let r;
      try{r=await pollMesh(m.task_id,{cfg:{...meshConfig(),provider:m.provider==='fixture'?'fixture':meshConfig().provider}});errors=0}
      catch(e){if(e.status===401||e.status===403||++errors>=6){await pool.query(`update tech_pack_models set status='failed',error=$2,completed_at=now() where id=$1`,[id,clipText(e.message,240)]);return}await new Promise(r=>setTimeout(r,meshPollMs()));continue}
      if(r.status==='failed'){await pool.query(`update tech_pack_models set status='failed',error=$2,completed_at=now() where id=$1`,[id,r.error||'The 3D service could not make a model.']);return}
      if(r.status==='done'){
        try{
          const cfg=meshConfig(),stl=await fetchAsset(r.stlUrl,{kind:'stl',cfg:{...cfg,provider:m.provider==='fixture'?'fixture':cfg.provider}}),info=stlInfo(stl);
          if(!info)throw new Error('The 3D service sent a file that is not a valid STL.');
          await mkdir(meshDir(),{recursive:true});
          const stlFile=`${id}.stl`;await writeFile(join(meshDir(),stlFile),stl);
          let thumbFile=null;
          if(r.thumbUrl){try{const t=await fetchAsset(r.thumbUrl,{kind:'thumb',cfg:{...cfg,provider:m.provider==='fixture'?'fixture':cfg.provider}}),jpg=await sharp(t).resize({width:640,height:640,fit:'inside'}).flatten({background:'#ffffff'}).jpeg({quality:82}).toBuffer();thumbFile=`${id}.jpg`;await writeFile(join(meshDir(),thumbFile),jpg)}catch{thumbFile=null}}
          await pool.query(`update tech_pack_models set status='done',progress=100,stl_file=$2,thumb_file=$3,stl_bytes=$4,triangles=$5,size=$6,credits=$7,completed_at=now() where id=$1`,[id,stlFile,thumbFile,stl.length,info.triangles,JSON.stringify(info.size),r.credits]);
          const p=(await pool.query(`select p.title,m.client_id,m.product_id,m.tech_pack_id from tech_pack_models m join products p on p.id=m.product_id where m.id=$1`,[id])).rows[0];
          if(p)await pool.query(`insert into activities(client_id,product_id,type,summary,metadata) values($1,$2,'tech-pack',$3,$4)`,[p.client_id,p.product_id,`3D model (STL) made for ${p.title} from the client photo`,{techPackId:p.tech_pack_id,modelId:id}]).catch(()=>{});
        }catch(e){await pool.query(`update tech_pack_models set status='failed',error=$2,completed_at=now() where id=$1`,[id,clipText(e.message,240)])}
        return;
      }
      await pool.query('update tech_pack_models set progress=$2 where id=$1',[id,r.progress||0]);
      await new Promise(r=>setTimeout(r,meshPollMs()));
    }
  }finally{meshPolls.delete(id)}
}
async function runModelRecovery(){
  await pool.query(`update tech_pack_models set status='failed',error='The 3D service took too long. Try again.',completed_at=now() where status='running' and created_at<now()-interval '25 minutes'`);
  await pool.query(`update tech_pack_models set status='failed',error='The request did not reach the 3D service. Try again.',completed_at=now() where status='running' and task_id is null and created_at<now()-interval '3 minutes'`);
  const open=(await pool.query(`select id from tech_pack_models where status='running' and task_id is not null order by created_at limit 5`)).rows;
  let n=0;for(const r of open){if(!meshPolls.has(r.id)){setImmediate(()=>followModel(r.id).catch(()=>{}));n++}}
  return n;
}
async function modelView(row,{withThumb=false}={}){
  if(!row)return null;
  let thumb=null;if(withThumb&&row.thumb_file){try{thumb='data:image/jpeg;base64,'+(await readFile(join(meshDir(),row.thumb_file))).toString('base64')}catch{}}
  return {id:row.id,status:row.status,progress:row.progress,provider:row.provider,model:row.model,createdAt:row.created_at,completedAt:row.completed_at,packVersion:row.pack_version,triangles:row.triangles,size:row.size,bytes:row.stl_bytes==null?null:Number(row.stl_bytes),credits:row.credits,error:row.error||null,thumb,hasFile:Boolean(row.stl_file),source:row.source||'photo',sourceScore:row.source_score,forced:Boolean(row.forced)};
}
app.post('/v1/admin/products/:id/tech-pack/model',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  if(!UUID_RE.test(String(req.params.id)))return reply.code(404).send({error:'Product not found'});
  const row=(await pool.query('select id,product_id,client_id,version,data,updated_at from tech_packs where product_id=$1',[req.params.id])).rows[0];if(!row)return reply.code(404).send({error:'Save the tech pack first'});
  const pick=UUID_RE.test(String(req.body?.checkId||''))?String(req.body.checkId):null; // the render staff picked; it is used as it is, even if the pack has changed since
  const r=await startModel(row,{actor:req.auth.sub,source:['photo','hero'].includes(req.body?.source)?req.body.source:'render',checkId:pick,force:req.body?.force===true});
  if(r.gated)return reply.code(409).send({error:r.gated,gate:r.gate});
  if(r.unavailable)return reply.code(503).send({error:r.unavailable});
  if(r.noPhoto)return reply.code(400).send({error:'Add a photo first.'});
  if(r.limited)return reply.code(429).send({error:r.limited});
  if(r.failed)return reply.code(502).send({error:r.failed});
  if(r.already)return reply.code(409).send({error:'A 3D model is already being made for this product',id:r.id});
  return reply.code(202).send({started:true,id:r.id});
});
app.get('/v1/admin/tech-pack-models/:id/:file',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  if(!UUID_RE.test(String(req.params.id))||!['stl','thumb'].includes(req.params.file))return reply.code(404).send({error:'Not found'});
  const m=(await pool.query(`select m.stl_file,m.thumb_file,p.title from tech_pack_models m join products p on p.id=m.product_id where m.id=$1 and m.status='done'`,[req.params.id])).rows[0];
  const file=req.params.file==='stl'?m?.stl_file:m?.thumb_file;if(!file)return reply.code(404).send({error:'Not found'});
  const name=`${String(m.title||'model').replace(/[^\w.-]+/g,'-').replace(/^-+|-+$/g,'').slice(0,60)||'model'}-3d`;
  return req.params.file==='stl'?reply.type('model/stl').header('content-disposition',`attachment; filename="${name}.stl"`).send(createReadStream(join(meshDir(),file))):reply.type('image/jpeg').send(createReadStream(join(meshDir(),file)));
});
// Re-run on demand. The console can always re-run; a client may retry a failed read up to the attempt limit.
async function startAiRun(row,{force=true}={}){
  await pool.query(`update tech_packs set ai_status='pending',ai_error=null where id=$1`,[row.id]);
  setImmediate(()=>enrichPhotoDraft(row.id,{force}).catch(e=>app.log.warn({err:e.message},'ai re-run failed')));
}
app.post('/v1/admin/ai/auto-retry',{preHandler:[authenticate,adminOnly]},async()=>runAiAutoRetry());
app.post('/v1/admin/ai/recover',{preHandler:[authenticate,adminOnly]},async()=>({restarted:await runAiRecovery()}));
app.post('/v1/admin/products/:id/tech-pack/ai',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  if(!aiEnabled())return reply.code(503).send({error:'The assistant needs ANTHROPIC_API_KEY on the service'});
  const ctx=await loadAdminTechPack(req.params.id);if(!ctx)return reply.code(404).send({error:'Product not found'});
  if(!ctx.techPack)return reply.code(409).send({error:'Save the tech pack first'});
  if(ctx.techPack.ai_status==='pending'&&new Date(ctx.techPack.ai_started_at||0)>new Date(Date.now()-AI_STALE_MINUTES*60000))return reply.code(409).send({error:'The assistant is already running on this pack'});
  {const cur=normalizeTechPack(ctx.techPack.data); // a pack with a graphic or a written brief can be drafted without a product photo; only one with nothing at all to read is refused
   if(!cur.sketches.some(s=>s.image)&&!cur.artwork.length&&!(await productBriefText(ctx.product.id,ctx.product.description_html)))return reply.code(400).send({error:'Add a photo or sketch first — the assistant reads the first view'})}
  if(ctx.techPack.ai_status==='locked'||!ctx.techPack.billing)await pool.query(`update tech_packs set billing='admin' where id=$1`,[ctx.techPack.id]);
  // Start over (explicit, staff only): drop everything the assistant and the customer put in the pack except the reference photo,
  // forget the earlier assistant draft, and run as a first run. For a pack whose earlier runs left values that now read as the
  // customer's own typing (re-runs made before the merge was fixed), or any pack that should simply be redrawn from the photo.
  let startedOver=false;
  if(req.body?.startOver===true){
    const cur=normalizeTechPack(ctx.techPack.data),photo=cur.sketches.find(sk=>sk.image&&!/^cutout-/.test(String(sk.id||'')));
    if(!photo)return reply.code(400).send({error:'Add a photo first — a pack is started over from its reference photo'});
    const blank=normalizeTechPack({...seedTechPack(ctx),sketches:[{...photo,callouts:[]}]});blank.style.designer=cur.style.designer;
    await pool.query(`update tech_packs set data=$2,ai_draft=null,ai_draft_at=null,updated_at=now() where id=$1`,[ctx.techPack.id,blank]);
    await pool.query(`insert into activities(client_id,product_id,actor_id,type,summary,metadata) values($1,$2,$3,'tech-pack',$4,$5)`,[ctx.product.client_id,ctx.product.id,req.auth.sub,`Tech pack for ${ctx.product.title} started over from its reference photo`,{techPackId:ctx.techPack.id}]).catch(()=>{});
    startedOver=true;
  }
  await startAiRun(ctx.techPack);
  return {aiStatus:'pending',startedOver};
});
app.post('/v1/products/:id/tech-pack/draft/ai',{preHandler:authenticate},async(req,reply)=>{
  if(req.auth.role!=='client'||req.auth.preview)return reply.code(403).send({error:'Client drafts are edited from the client hub'});
  if(!aiEnabled())return reply.code(503).send({error:'The assistant is not available right now'});
  const row=await loadClientDraft(req.params.id,req.auth.clientId);if(!row)return reply.code(404).send({error:'Tech pack draft not found'});
  if(row.status!=='draft')return reply.code(409).send({error:'This tech pack has been submitted to Future Basics'});
  if(row.ai_status==='pending'&&new Date(row.ai_started_at||0)>new Date(Date.now()-AI_STALE_MINUTES*60000))return reply.code(409).send({error:'The assistant is already reading your photo'});
  if((row.ai_attempts||0)>=AI_MAX_ATTEMPTS)return reply.code(429).send({error:'The assistant has tried three times — submit the draft and Future Basics will finish it with you'});
  if(!normalizeTechPack(row.data).sketches.some(s=>s.image))return reply.code(400).send({error:'Add a photo first (Callouts → View settings → Replace image)'});
  if(row.ai_status==='locked'){const st=await unlockTechPack(row);if(st==='locked')return reply.code(402).send({error:'This tech pack is waiting for payment',aiStatus:'locked',pricing:techPackPricing(),checkoutUrl:row.pay_invoice_url||null});return {aiStatus:st}}
  if(row.ai_status==null&&billingOn()){const ent=await techPackEntitlement(row.client_id,row.id);if(ent==='locked'){await pool.query(`update tech_packs set ai_status='locked' where id=$1`,[row.id]);return reply.code(402).send({error:'This tech pack is waiting for payment',aiStatus:'locked',pricing:techPackPricing(),checkoutUrl:null})}await pool.query(`update tech_packs set billing=$2 where id=$1`,[row.id,ent])}
  await startAiRun(row);
  return {aiStatus:'pending'};
});
// Single-pack payment: opens (or reuses) the Shopify checkout for this pack.
app.post('/v1/products/:id/tech-pack/checkout',{preHandler:authenticate},async(req,reply)=>{
  if(req.auth.role!=='client'||req.auth.preview)return reply.code(403).send({error:'Client drafts are edited from the client hub'});
  const row=await loadClientDraft(req.params.id,req.auth.clientId);if(!row)return reply.code(404).send({error:'Tech pack draft not found'});
  if(row.status!=='draft')return reply.code(409).send({error:'This tech pack has been submitted to Future Basics — we will finish it with you',aiStatus:row.ai_status||null});
  if(row.ai_status!=='locked')return reply.code(409).send({error:'This tech pack does not need payment',aiStatus:row.ai_status||null});
  // Whatever goes wrong at Shopify (down, a missing scope, a rejected draft order) is ours to sort out, never a raw error on the pay button.
  let out;
  try{out=await techPackCheckout(row,{email:req.auth.email})}
  catch(e){
    if(e.statusCode===503&&/not set up/i.test(e.message||''))throw e; // the deliberate "payments are not set up yet" message
    app.log.error({err:e.message,packId:row.id},'tech pack checkout failed');
    return reply.code(502).send({error:'We could not open checkout just now. Try again in a minute — if it keeps happening, message Future Basics and we will unlock the pack for you.',code:'CHECKOUT_UNAVAILABLE'});
  }
  return {...out,amountCents:TECH_PACK_PRICE_CENTS,currency:'USD'};
});
// After paying (or joining): re-check and start the assistant.
app.post('/v1/products/:id/tech-pack/unlock',{preHandler:authenticate},async(req,reply)=>{
  if(req.auth.role!=='client'||req.auth.preview)return reply.code(403).send({error:'Client drafts are edited from the client hub'});
  const row=await loadClientDraft(req.params.id,req.auth.clientId);if(!row)return reply.code(404).send({error:'Tech pack draft not found'});
  if(row.status!=='draft')return reply.code(409).send({error:'This tech pack has been submitted to Future Basics',aiStatus:row.ai_status||null});
  const st=await unlockTechPack(row);
  return {aiStatus:st,pricing:st==='locked'?techPackPricing():null,checkoutUrl:st==='locked'?row.pay_invoice_url||null:null};
});
// Test rig only: marks a pack paid without Shopify.
app.post('/v1/dev/pay/:packId',async(req,reply)=>{
  if(process.env.DEV_BYPASS_AUTH!=='true')return reply.code(404).send({error:'Not found'});
  const r=await pool.query(`update tech_packs set paid_at=now(),pay_order_id='dev',billing='single' where id=$1 and ai_status='locked' returning id`,[req.params.packId]);
  return {paid:r.rowCount===1};
});
// Where a self-serve room came from: utm_* from the ad link, the referrer and the landing path, captured once on /start. First touch wins; the console shows it on the room.
function cleanAttribution(a){if(!a||typeof a!=='object')return null;const pick=k=>{const v=String(a[k]??'').trim().slice(0,120);return v||undefined};
  const out={source:pick('source'),medium:pick('medium'),campaign:pick('campaign'),content:pick('content'),term:pick('term'),referrer:pick('referrer'),landing:pick('landing'),firstSeenAt:pick('firstSeenAt'),lang:pick('lang')};
  Object.keys(out).forEach(k=>out[k]===undefined&&delete out[k]);if(out.referrer&&!/^https?:\/\//.test(out.referrer))delete out.referrer;return Object.keys(out).length?{...out,recordedAt:new Date().toISOString()}:null}
// A buyer who arrived through a factory's link (source f-CODE) carries that factory on their room.
async function withPartner(attribution){
  const sm=/^s-([a-z0-9][a-z0-9-]{0,29})$/i.exec(attribution?.source||'');
  if(sm){const who=await staffFor(sm[1]).catch(()=>null);const {source,...rest}=attribution;return who?{...rest,source:'staff link',staff:who.first,staffHandle:who.handle}:rest}
  const m=/^f-([A-Z0-9]{6})$/i.exec(attribution?.source||'');if(!m)return attribution;
  const p=(await pool.query('select id,company,code from partners where code=$1',[m[1].toUpperCase()])).rows[0];
  return p?{...attribution,partner:p.company,partnerId:p.id,partnerCode:p.code}:attribution;
}
// ---- Factory sign-up (the fair page). A factory gets its own link to hand to its buyers; staff are told, and the factory is emailed
// its link when it gave an email. Codes are six letters and digits without look-alikes (no 0/O, 1/I/L).
const PARTNER_ALPHABET='ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const partnerCode=()=>Array.from(randomBytes(6),b=>PARTNER_ALPHABET[b%PARTNER_ALPHABET.length]).join('');
const partnerLink=(code,lang)=>`${clientHubUrl}/start?ref=f-${code}${lang&&lang!=='en'?`&lang=${lang}`:''}`;
app.post('/v1/public/factories',async(req,reply)=>{
  if(!publicIntakeAllowed(req.ip,{bucket:'factory',limit:Number(process.env.FACTORY_SIGNUP_LIMIT)||20}))return reply.code(429).send({error:'Too many sign-ups from here. Please try again in an hour.'});
  const b=req.body||{},f=(k,n=200)=>String(b[k]??'').trim().slice(0,n)||null;
  if(f('website'))return reply.code(202).send({ok:true}); // honeypot
  const company=f('company',160),email=(f('email',254)||'').toLowerCase()||null,wechat=f('wechat',80),phone=f('phone',60);
  const lang=['en','zh','zh-hk'].includes(b.lang)?b.lang:'en';let source=f('source',60);
  { const ref=/^ff-([a-z0-9]{6})$/i.exec(source||''); // passed on by another factory: say which one, so staff can see who is spreading it
    if(ref){const from=(await pool.query('select company from partners where code=$1',[ref[1].toUpperCase()])).rows[0];source=from?`Referred by ${from.company}`.slice(0,60):'fair'} }
  if(!company)return reply.code(400).send({error:'Enter the company name'});
  if(!email&&!wechat&&!phone)return reply.code(400).send({error:'Leave at least one way to reach you: email, WeChat or phone'});
  if(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email))return reply.code(400).send({error:'Check the email address'});
  let row=null;
  for(let i=0;i<5&&!row;i++)row=(await pool.query(`insert into partners(code,company,contact_name,email,wechat,phone,city,makes,source,lang) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
    on conflict(code) do nothing returning *`,[partnerCode(),company,f('contact',140),email,wechat,phone,f('city',80),f('makes',500),source,lang])).rows[0];
  if(!row)return reply.code(503).send({error:'Could not make a code just now — try again'});
  const link=partnerLink(row.code,lang),fb=(await pool.query(`select id from clients where slug='future-basics'`)).rows[0];
  const who=[row.contact_name,row.email,row.wechat&&`WeChat ${row.wechat}`,row.phone].filter(Boolean).join(' · ');
  if(fb)await pool.query(`insert into notifications(client_id,type,title,entity_type,entity_id) values($1,'partner',$2,'partner',$3)`,[fb.id,`New factory${source?` from ${source}`:''}: ${company}${row.city?` (${row.city})`:''} — ${who}`,row.id]).catch(()=>{});
  await notifyStaff(`New factory sign-up${source?` · ${source}`:''}: ${company}`,`<p><strong>${emailEscape(company)}</strong>${row.city?` · ${emailEscape(row.city)}`:''} signed up${source?` at <strong>${emailEscape(source)}</strong>`:''}.</p><p>${emailEscape(who)}</p>${row.makes?`<p>Makes: ${emailEscape(row.makes)}</p>`:''}<p>Their referral link: ${emailEscape(link)}</p>`);
  // the factory also gets its own page: the packs its buyers start appear there, ready for a quote
  let pageUrl=null;try{pageUrl=(await ensureFactoryPage(await supplierForPartner(row))).url}catch(e){app.log.warn({err:e.message,partnerId:row.id},'factory page not made')}
  if(email){
    const zh=lang!=='en',hk=lang==='zh-hk';
    sendHubEmail({to:email,subject:zh?(hk?'你的 Future Basics 工廠連結':'你的 Future Basics 工厂链接'):'Your Future Basics factory link',
      html:hubEmailShell(zh?(hk?'這是你的工廠連結':'这是你的工厂链接'):'Your factory link',zh
        ?`<p>${emailEscape(company)}，${hk?'多謝登記。把這個連結發給你的海外客戶，他們由這裡開始的技術包會連同中文版直接交到你手上：':'感谢注册。把这个链接发给你的海外客户，他们从这里开始的技术包会带着中文版直接给到你：'}</p>${hubButton(link,hk?'打開連結':'打开链接')}<p style="word-break:break-all">${emailEscape(link)}</p>${pageUrl?`<p>${hk?'客戶開始並由我們發佈的技術包，會出現在你的專屬頁面，可直接報價（免費、無需帳號）：':'客户开始并由我们发布的技术包，会出现在你的专属页面，可直接报价（免费、无需账号）：'}</p>${hubButton(pageUrl,hk?'打開我的頁面':'打开我的页面')}`:''}`
        :`<p>Thanks for signing up, ${emailEscape(company)}. Send this link to your overseas buyers. The tech packs they start from it come to you with a Chinese version:</p>${hubButton(link,'Open the link')}<p style="word-break:break-all">${emailEscape(link)}</p>${pageUrl?`<p>The tech packs your buyers start, once Future Basics has published them, appear on your own page, ready for your quote. It is free and needs no account:</p>${hubButton(pageUrl,'Open my page')}<p style="font-size:12px;color:#717177">Keep this page link private.</p>`:''}`)}).catch(e=>app.log.warn({err:e.message,partnerId:row.id},'factory link email not sent'));
  }
  return reply.code(201).send({code:row.code,link,pageUrl});
});
registerFactoryRoutes(app, { pool, authenticate, adminOnly, normalizeVerification, ensureFactoryPage, supplierForPartner });
// The start page names the factory a visitor came through, so they know who will see their pack. Only the company name is given out.
app.get('/v1/public/factories/:code',async(req,reply)=>{
  if(!throttle(`partnerlookup:${req.ip}`,{limit:120,windowMs:3600_000}))return reply.code(429).send({error:'Too many requests'});
  const m=/^(?:f-)?([A-Z0-9]{6})$/i.exec(String(req.params.code||''));if(!m)return reply.code(404).send({error:'Not found'});
  const p=(await pool.query('select company from partners where code=$1',[m[1].toUpperCase()])).rows[0];
  return p?{company:p.company}:reply.code(404).send({error:'Not found'});
});
const partnerView=(r,buyers)=>({id:r.id,code:r.code,company:r.company,contactName:r.contact_name,jobTitle:r.job_title,email:r.email,wechat:r.wechat,phone:r.phone,city:r.city,website:r.website,makes:r.makes,moqNote:r.moq_note,rating:r.rating,notes:r.notes,source:r.source,lang:r.lang,supplierId:r.supplier_id,createdAt:r.created_at,buyers:buyers??r.buyers??0,link:partnerLink(r.code,r.lang)});
app.get('/v1/admin/partners',{preHandler:[authenticate,adminOnly]},async()=>{
  const rows=(await pool.query(`select p.*,(select count(*)::int from clients c where c.acquisition->>'partnerId'=p.id::text) buyers from partners p order by p.created_at desc limit 500`)).rows;
  return {partners:rows.map(r=>({...r,...partnerView(r)}))};
});
// Fair notes (staff, on a phone): a factory met at a booth. Only the company is needed; the rest is whatever there was time for.
app.post('/v1/admin/partners',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const c=cleanPartner(req.body||{});if(c.error)return reply.code(400).send({error:c.error});const q=c.p;
  const dup=(await pool.query('select * from partners where lower(company)=lower($1) and coalesce(lower(email),\'\')=coalesce($2,\'\') limit 1',[q.company,q.email||''])).rows[0];
  if(dup&&req.body?.allowDuplicate!==true)return reply.code(409).send({error:`${dup.company} is already in the list`,partner:partnerView(dup)});
  let row=null;
  for(let i=0;i<5&&!row;i++)row=(await pool.query(`insert into partners(code,company,contact_name,job_title,email,wechat,phone,city,website,makes,moq_note,rating,notes,source,lang,created_by) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
    on conflict(code) do nothing returning *`,[partnerCode(),q.company,q.contactName,q.jobTitle,q.email,q.wechat,q.phone,q.city,q.website,q.makes,q.moqNote,q.rating,q.notes,q.source,q.lang,req.auth.sub])).rows[0];
  if(!row)return reply.code(503).send({error:'Could not make a code just now: try again'});
  return reply.code(201).send({partner:partnerView(row,0)});
});
app.patch('/v1/admin/partners/:id',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  if(!UUID_RE.test(String(req.params.id)))return reply.code(404).send({error:'Not found'});
  const cur=(await pool.query('select * from partners where id=$1',[req.params.id])).rows[0];if(!cur)return reply.code(404).send({error:'Not found'});
  const c=cleanPartner({company:cur.company,contactName:cur.contact_name,jobTitle:cur.job_title,email:cur.email,wechat:cur.wechat,phone:cur.phone,city:cur.city,website:cur.website,makes:cur.makes,moqNote:cur.moq_note,rating:cur.rating,notes:cur.notes,source:cur.source,lang:cur.lang,...(req.body||{})});
  if(c.error)return reply.code(400).send({error:c.error});const q=c.p;
  const row=(await pool.query(`update partners set company=$2,contact_name=$3,job_title=$4,email=$5,wechat=$6,phone=$7,city=$8,website=$9,makes=$10,moq_note=$11,rating=$12,notes=$13,source=$14,lang=$15,updated_at=now() where id=$1 returning *`,
    [cur.id,q.company,q.contactName,q.jobTitle,q.email,q.wechat,q.phone,q.city,q.website,q.makes,q.moqNote,q.rating,q.notes,q.source,q.lang])).rows[0];
  return {partner:partnerView(row)};
});
// A factory met at a fair becomes a supplier record the production runs can use.
async function supplierForPartner(p){
  if(p.supplier_id)return p.supplier_id;
  const note=[p.makes&&`Makes: ${p.makes}`,p.moq_note&&`MOQ/price: ${p.moq_note}`,p.notes,p.source&&`Met at ${p.source}`,p.wechat&&`WeChat ${p.wechat}`].filter(Boolean).join('\n');
  const sup=(await pool.query(`insert into suppliers(name,contact_email,contact_phone,country,notes) values($1,$2,$3,$4,$5) on conflict(name) do update set updated_at=now() returning id`,[p.company,p.email,p.phone,'China',note||null])).rows[0];
  await pool.query('update partners set supplier_id=$2,updated_at=now() where id=$1',[p.id,sup.id]);
  return sup.id;
}
app.post('/v1/admin/partners/:id/supplier',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  if(!UUID_RE.test(String(req.params.id)))return reply.code(404).send({error:'Not found'});
  const p=(await pool.query('select * from partners where id=$1',[req.params.id])).rows[0];if(!p)return reply.code(404).send({error:'Not found'});
  if(p.supplier_id)return reply.code(200).send({supplierId:p.supplier_id,already:true});
  return reply.code(201).send({supplierId:await supplierForPartner(p)});
});
// The factory's own page for a factory met at a fair (it becomes a supplier first if it is not one): copy it, or email it.
app.post('/v1/admin/partners/:id/page',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  if(!UUID_RE.test(String(req.params.id)))return reply.code(404).send({error:'Not found'});
  const p=(await pool.query('select * from partners where id=$1',[req.params.id])).rows[0];if(!p)return reply.code(404).send({error:'Not found'});
  const sid=await supplierForPartner(p),page=await ensureFactoryPage(sid);
  return {supplierId:sid,pageUrl:page.url,startUrl:page.startUrl,email:p.email||''};
});
// A business card photo read into fields to confirm. Nothing is kept from the photo.
app.post('/v1/admin/partners/scan',{preHandler:[authenticate,adminOnly],bodyLimit:12_000_000},async(req,reply)=>{
  if(!throttle(`cardscan:${req.auth.sub}`,{limit:120,windowMs:3600_000}))return reply.code(429).send({error:'Too many scans this hour: type this one in'});
  const m=/^data:image\/(png|jpe?g|webp|heic|heif);base64,(.+)$/i.exec(String(req.body?.image||''));if(!m)return reply.code(400).send({error:'Send a photo of the card'});
  if(process.env.AI_FIXTURE)return {fields:FIXTURE_CARD};
  if(!aiEnabled())return reply.code(503).send({error:'Card reading is not available: type the details in'});
  let jpeg;try{jpeg=await sharp(Buffer.from(m[2],'base64')).rotate().resize({width:1800,height:1800,fit:'inside',withoutEnlargement:true}).jpeg({quality:88}).toBuffer()}catch{return reply.code(400).send({error:'That photo could not be opened: take it again'})}
  try{
    const out=await timed('anthropic',()=>callJsonSchema(CARD_SYSTEM,[{type:'image',source:{type:'base64',media_type:'image/jpeg',data:jpeg.toString('base64')}},{type:'text',text:'Read this card.'}],CARD_SCHEMA,{maxTokens:900}));
    return {fields:Object.fromEntries(Object.entries(out).map(([k,v])=>[k,String(v??'').trim()]))};
  }catch(e){return reply.code(502).send({error:'The card could not be read: type the details in'})}
});
app.post('/v1/public/start',{bodyLimit:16_000_000},async(req,reply)=>{
  if(!publicIntakeAllowed(req.ip,{bucket:'start',limit:Number(process.env.START_RATE_LIMIT)||12}))return reply.code(429).send({error:'Too many submissions. Please try again in an hour.'});
  const b=req.body||{};
  if(String(b.website||'').trim())return reply.code(202).send({ok:true});                       // honeypot
  const email=typeof b.email==='string'?b.email.trim().toLowerCase():'',name=String(b.name||'').trim().slice(0,140),title=String(b.title||'').trim().slice(0,200),notes=String(b.notes||'').trim().slice(0,3000),attribution=await withPartner(cleanAttribution(b.attribution));
  if(email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email))return reply.code(400).send({error:'Enter the email you want us to reach you at'});
  if(!title)return reply.code(400).send({error:'Give the product a name'});
  if(emailDomain(email)==='thefuturebasics.com')return reply.code(400).send({error:'Use the work console to start a tech pack for a client'});
  const prep=await preparePhotos(b.photos);if(prep.bad)return reply.code(400).send({error:`Photo ${prep.bad} could not be opened — re-save it as a JPG or PNG and try again`});
  const photos=prep.photos;if(!photos.length)return reply.code(400).send({error:'Add at least one photo or screenshot'});
  const sketches=photos.map((image,i)=>({id:`photo-${i+1}`,view:i===0?'front':'detail',label:i===0?'Reference photo':`Reference photo ${i+1}`,image,garmentWidthIn:null,callouts:[]}));
  const db=await pool.connect();let released=false;const release=()=>{if(!released){released=true;db.release()}};
  try{
    await db.query('begin');
    await db.query('select pg_advisory_xact_lock(hashtext($1))',[email]); // a double-tap sends two of these at once: the second waits and finds the room the first made
    let client=await clientForEmail(email,db),brandNew=false;
    if(!client){
      const lead=(await db.query(`select * from clients where status='lead' and archived_at is null and (lower(contact_email)=$1 or $1=any(allowed_emails)) order by created_at desc limit 1`,[email])).rows[0];
      if(lead){
        client=(await db.query(`update clients set status='active',allowed_emails=(select array_agg(distinct e) from unnest(allowed_emails||$2::text[]) e),activated_at=coalesce(activated_at,now()),
          contact_name=coalesce(nullif(contact_name,''),$3),acquisition=coalesce(acquisition,$4::jsonb) where id=$1 returning *`,[lead.id,[email],name||null,attribution?JSON.stringify(attribution):null])).rows[0];
      }else{
        // The name is not unique (two people called Alex, or the same person twice): the plain slug first, then a random suffix.
        // Each try is an insert that does nothing on a clash, so a taken slug (even one taken a moment ago by someone else) just means another try, never a 500.
        const base=intakeSlug(name||email.split('@')[0]);
        for(let attempt=0;attempt<8&&!client;attempt++){
          const slug=attempt===0?base:`${base.slice(0,40)}-${randomBytes(attempt<4?3:5).toString('hex')}`;
          client=(await db.query(`insert into clients(slug,name,status,contact_name,contact_email,allowed_emails,notes,activated_at,acquisition) values($1,$2,'active',$3,$4,$5,$6,now(),$7::jsonb) on conflict(slug) do nothing returning *`,
            [slug,name||email.split('@')[0],name||null,email,[email],`Self-serve · started a tech pack from a photo`,attribution?JSON.stringify(attribution):null])).rows[0]||null;
        }
        if(!client)throw new Error('could not find a free room name');
        brandNew=true;
      }
    }else if(attribution&&!client.acquisition){client=(await db.query(`update clients set acquisition=$2::jsonb where id=$1 and acquisition is null returning *`,[client.id,JSON.stringify(attribution)])).rows[0]||client}
    const user=(await db.query(`insert into users(client_id,email,role) values($1,$2,'client') on conflict(email) do update set client_id=excluded.client_id,role=excluded.role returning *`,[client.id,email])).rows[0];
    let project=(await db.query(`select * from projects where client_id=$1 and archived_at is null and status not in ('archive','archived') and name='Product development' limit 1`,[client.id])).rows[0];
    if(!project)project=(await db.query(`insert into projects(client_id,name,status,milestone) values($1,'Product development','active','Development — tech pack')
      on conflict(client_id,name) do update set status='active',updated_at=now() returning *`,[client.id])).rows[0];
    const dup=await recentDuplicateDraft(db,{clientId:client.id,title,photo:photos[0]});
    let product,pack,ai;
    if(dup){product={id:dup.product_id,title};pack={id:dup.pack_id};ai=dup.ai_status==='locked'?'locked':(dup.ai_status==='pending'||dup.ai_status==='done')?'pending':null}
    else{({product,pack}=await createClientDraft(db,{clientId:client.id,clientName:client.name,project,title,description:notes,userId:user.id,sketches,source:'photo'}));
      ai=aiEnabled()?(await gateNewPhotoDraft(db,{clientId:client.id,packId:pack.id})).ai:null}
    await db.query('commit');release(); // from here on this request needs the pool for its own queries: never hold a connection while asking for another
    if(!dup&&ai==='pending')setImmediate(()=>enrichPhotoDraft(pack.id).catch(e=>app.log.warn({err:e.message},'enrich failed')));
    // Only a room created in this request hands out a session: the email is unverified, and a known room must be entered with a code.
    // The same tap sent twice is answered from the draft the first one made (no second welcome email).
    let token=null;
    if(brandNew)token=await issueClientToken(user,client,email,{unverified:true}); // a lead's room was somebody's before this tap, so it takes a code like any known room
    else if(throttle(`code:${email}`,CODE_ASK)){const code=String(randomInt(100000,1000000));await pool.query('insert into login_codes(email,code_hash,expires_at) values($1,$2,now()+interval \'10 minutes\')',[email,hash(code)]);await sendCode(email,code).catch(e=>app.log.warn({err:e.message},'start: code email failed'))}
    const link=`${clientHubUrl}/tech-packs/${product.id}`;
    if(!dup)sendHubEmail({to:email,subject:`Your tech pack draft — ${product.title}`,html:hubEmailShell('Your tech pack draft is started',
      `<p>Hi${name?' '+emailEscape(name.split(' ')[0]):''},</p><p>${ai==='locked'?`Your photo is saved on a new tech pack draft for <strong>${emailEscape(product.title)}</strong>. Your first pack was on us; open this one to have the assistant draft it for $${(TECH_PACK_PRICE_CENTS/100).toFixed(0)}${MEMBERSHIP_URL?` or join the studio membership`:''} — or fill it in yourself, which is always free.`:`We turned your photo into the first page of a tech pack for <strong>${emailEscape(product.title)}</strong>. Add callouts, measurements, materials and colours whenever you like, then submit it and Future Basics will finish it with you.`}</p>${hubButton(link,'Open your tech pack')}<p style="color:#717177;font-size:13px">Sign in with this email address — we send a six-digit code, no password.</p>`)}).catch(e=>app.log.warn({err:e.message},'start: welcome email failed'));
    return reply.code(201).send({ok:true,token,needsCode:!token,email,product:{id:product.id,title:product.title},project:{id:project.id,name:project.name},client:{id:client.id,name:client.name},link,ai:ai||'off'});
  }catch(e){await db.query('rollback').catch(()=>{});throw e}finally{release()}
});
// A new client opens their own hub room from a link, with no tech pack: company, name and email are enough. The room is active at once
// and its only way in is that email (never the email's whole domain: a gmail.com address must not open the room to everyone on gmail.com).
// Only a room made in this request hands out a session; an email that already has a room (or was a lead) takes a code like any known room.
app.post('/v1/public/join',async(req,reply)=>{
  if(!publicIntakeAllowed(req.ip,{bucket:'join',limit:Number(process.env.JOIN_RATE_LIMIT)||12}))return reply.code(429).send({error:'Too many submissions. Please try again in an hour.'});
  const b=req.body||{};
  if(String(b.fax||'').trim())return reply.code(202).send({ok:true});                       // honeypot
  const one=(v,n)=>String(v??'').replace(/\s+/g,' ').trim().slice(0,n);
  const company=one(b.company,140),name=one(b.name,140),email=one(b.email,254).toLowerCase(),phone=one(b.phone,80),site=one(b.website,300),about=String(b.about??'').trim().slice(0,1500);
  if(company.length<2)return reply.code(400).send({error:'Enter your company or brand name'});
  if(name.length<2)return reply.code(400).send({error:'Enter your name'});
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email))return reply.code(400).send({error:'Enter the email you want to sign in with'});
  if(emailDomain(email)==='thefuturebasics.com')return reply.code(400).send({error:'Future Basics staff sign in to the work console'});
  const attribution=await withPartner(cleanAttribution(b.attribution));
  const db=await pool.connect();
  try{
    await db.query('begin');
    await db.query('select pg_advisory_xact_lock(hashtext($1))',[email]); // two taps at once: the second waits and finds the room the first made
    let client=await clientForEmail(email,db),brandNew=false,activatedLead=false;
    if(!client){
      const lead=(await db.query(`select * from clients where status='lead' and archived_at is null and (lower(contact_email)=$1 or $1=any(allowed_emails)) order by created_at desc limit 1`,[email])).rows[0];
      if(lead){
        client=(await db.query(`update clients set status='active',allowed_emails=(select array_agg(distinct e) from unnest(allowed_emails||$2::text[]) e),activated_at=coalesce(activated_at,now()),
          contact_name=coalesce(nullif(contact_name,''),$3),contact_phone=coalesce(nullif(contact_phone,''),nullif($4,'')),website_url=coalesce(nullif(website_url,''),nullif($5,'')) where id=$1 returning *`,[lead.id,[email],name,phone,site])).rows[0];
        activatedLead=true;
      }else{
        const base=intakeSlug(company);
        for(let attempt=0;attempt<8&&!client;attempt++){
          const slug=attempt===0?base:`${base.slice(0,40)}-${randomBytes(attempt<4?3:5).toString('hex')}`;
          client=(await db.query(`insert into clients(slug,name,status,contact_name,contact_email,contact_phone,website_url,allowed_emails,notes,activated_at,acquisition)
            values($1,$2,'active',$3,$4,nullif($5,''),nullif($6,''),$7,$8,now(),$9::jsonb) on conflict(slug) do nothing returning *`,
            [slug,company,name,email,phone,site,[email],`Self-serve · opened from the join link${about?`\nAbout: ${about}`:''}`,attribution?JSON.stringify(attribution):null])).rows[0]||null;
        }
        if(!client)throw new Error('could not find a free room name');
        brandNew=true;
      }
    }
    const user=(await db.query(`insert into users(client_id,email,name,role) values($1,$2,$3,'client') on conflict(email) do update set client_id=excluded.client_id,role=excluded.role returning *`,[client.id,email,name])).rows[0];
    if(brandNew||activatedLead)await db.query(`insert into notifications(client_id,type,title,entity_type,entity_id) values($1,'new-account',$2,'client',$3)`,[client.id,`${company} opened a hub account (${name}, ${email})`,client.id]);
    if(brandNew||activatedLead)await db.query(`update clients set onboarding_status='pending' where id=$1 and onboarding_status is null`,[client.id]); // the hub asks for the rest of their details on the first visit
    await db.query('commit');
    let token=null;
    if(brandNew)token=await issueClientToken(user,client,email,{unverified:true});
    else if(throttle(`code:${email}`,CODE_ASK)){const code=String(randomInt(100000,1000000));await pool.query('insert into login_codes(email,code_hash,expires_at) values($1,$2,now()+interval \'10 minutes\')',[email,hash(code)]);await sendCode(email,code).catch(e=>app.log.warn({err:e.message},'join: code email failed'))}
    if(brandNew||activatedLead){
      notifyStaff(`New hub account — ${company}`,`<p><strong>${emailEscape(company)}</strong> opened a hub room from the join link.</p><p>${emailEscape(name)} · ${emailEscape(email)}${phone?' · '+emailEscape(phone):''}${site?'<br>'+emailEscape(site):''}</p>${about?`<p>${emailEscape(about)}</p>`:''}${hubButton(`${workHubUrl}/clients/${client.id}`,'Open the room')}`).catch(()=>{});
      sendHubEmail({to:email,subject:'Your Future Basics hub is ready',html:hubEmailShell('Your hub is ready',`<p>Hi ${emailEscape(name.split(' ')[0])},</p><p>Your private room for <strong>${emailEscape(company)}</strong> is open. This is where your tech packs, quotes, samples, files and messages with us live.</p><p>Sign in any time with this email: we send a six-digit code, so there is no password to remember. To start your first product, add a photo and a few words, and the assistant drafts the tech pack for you.</p>${hubButton(`${clientHubUrl}/hub`,'Open your hub')}<p style="font-size:12px;color:#717177">If you did not ask for this, you can ignore this email.</p>`)}).catch(e=>app.log.warn({err:e.message},'join: welcome email failed'));
    }
    return reply.code(201).send({ok:true,token,needsCode:!token,email,client:{id:client.id,name:client.name}});
  }catch(e){await db.query('rollback').catch(()=>{});throw e}finally{db.release()}
});
// Signed-in clients start tech packs from the hub: with photos the assistant drafts the pack (same path as /start),
// without photos they get the blank template. `project` is an existing project row or null to use/create "Product development".
// Photos arrive as data URLs. Anything over 4000 px or ~1.8 MB is shrunk to a 2000 px JPEG (the model API takes at most 5 MB and
// 8000 px per image, and the pack stores at most ~1.9 MB per picture): a big phone photo posted straight to the API
// used to be dropped without a word. Smaller pictures are stored exactly as sent. Returns { photos, bad } where bad is the 1-based position of a file nothing can open.
const PHOTO_RE=/^data:image\/(png|jpe?g|webp);base64,([A-Za-z0-9+/=\s]+)$/i;
async function preparePhotos(list){
  const raw=(Array.isArray(list)?list:[]).filter(x=>typeof x==='string'&&PHOTO_RE.test(x)).slice(0,4),photos=[];
  for(const [i,p] of raw.entries()){
    try{
      const buf=Buffer.from(PHOTO_RE.exec(p)[2].replace(/\s/g,''),'base64'),meta=await sharp(buf).metadata();
      if(!meta.width||!meta.height)return {photos:[],bad:i+1};
      if(Math.max(meta.width,meta.height)>4000||buf.length>1_800_000)photos.push(`data:image/jpeg;base64,${(await sharp(buf).rotate().resize({width:2000,height:2000,fit:'inside',withoutEnlargement:true}).flatten({background:'#ffffff'}).jpeg({quality:86}).toBuffer()).toString('base64')}`);
      else photos.push(p);
    }catch{return {photos:[],bad:i+1}}
  }
  return {photos,bad:0};
}
// A double-tap on Create, or a retry after a slow network, must not make a second draft (and with it a locked duplicate):
// the same title with the same photo, from the same room, inside three minutes is the same draft.
async function recentDuplicateDraft(db,{clientId,title,photo}){
  if(!photo)return null;
  const md5=createHash('md5').update(photo).digest('hex'),stored=storedForm(photo); // a picture moved out of the pack is stored as a reference
  return (await db.query(`select p.id product_id,tp.id pack_id,tp.ai_status from tech_packs tp join products p on p.id=tp.product_id
    where tp.client_id=$1 and tp.initiated_by='client' and tp.status='draft' and p.title=$2 and tp.created_at>now()-interval '3 minutes'
    and exists(select 1 from jsonb_array_elements(tp.data->'sketches') sk where sk->>'image'=$4 or md5(sk->>'image')=$3) order by tp.created_at desc limit 1`,[clientId,title,md5,stored])).rows[0]||null;
}
async function startHubDraft(req,reply,{project,newProjectName}){
  const title=String(req.body?.title||'').trim().slice(0,200),productType=String(req.body?.productType||'').trim().slice(0,120),description=String(req.body?.description||'').trim().slice(0,3000);
  if(!title)return reply.code(400).send({error:'Give the product a name'});
  const prep=await preparePhotos(req.body?.photos);if(prep.bad)return reply.code(400).send({error:`Photo ${prep.bad} could not be opened — re-save it as a JPG or PNG and try again`});
  const photos=prep.photos;
  const sketches=photos.map((image,i)=>({id:`photo-${i+1}`,view:i===0?'front':'detail',label:i===0?'Reference photo':`Reference photo ${i+1}`,image,garmentWidthIn:null,callouts:[]}));
  const client=await pool.connect();
  try{
    await client.query('begin');
    if(!project){
      const name=String(newProjectName||'Product development').trim().slice(0,120)||'Product development';
      const c=(await client.query('select name from clients where id=$1',[req.auth.clientId])).rows[0];
      project=(await client.query(`insert into projects(client_id,name,status,milestone) values($1,$2,'active','Development — tech pack')
        on conflict(client_id,name) do update set status='active',archived_at=null,updated_at=now() returning *`,[req.auth.clientId,name])).rows[0];
      project.client_name=c?.name||'';
    }
    if(photos.length){
      const dup=await recentDuplicateDraft(client,{clientId:req.auth.clientId,title,photo:photos[0]});
      if(dup){await client.query('commit');const existing=await loadClientDraft(dup.product_id,req.auth.clientId);
        if(existing)return reply.code(201).send({...draftView(existing),ai:dup.ai_status==='locked'?'locked':(dup.ai_status==='pending'||dup.ai_status==='done')?'pending':'off',project:{id:existing.project_id,name:existing.project_name}})}
    }
    const {product,pack}=await createClientDraft(client,{clientId:req.auth.clientId,clientName:project.client_name,project,title,productType,description,userId:req.auth.sub,sketches,source:photos.length?'photo':'hub'});
    const gate=photos.length&&aiEnabled()?await gateNewPhotoDraft(client,{clientId:req.auth.clientId,packId:pack.id}):{ai:null,billing:null},ai=gate.ai;
    await client.query('commit');
    if(ai==='pending')setImmediate(()=>enrichPhotoDraft(pack.id).catch(e=>app.log.warn({err:e.message},'enrich failed')));
    return reply.code(201).send({...draftView({...pack,ai_status:ai,billing:gate.billing,title:product.title,product_type:product.product_type,project_id:project.id,client_name:project.client_name,project_name:project.name}),ai:ai||'off',project:{id:project.id,name:project.name}});
  }catch(e){await client.query('rollback');throw e}finally{client.release()}
}
app.post('/v1/projects/:id/tech-packs',{preHandler:authenticate,bodyLimit:16_000_000},async(req,reply)=>{
  if(req.auth.role!=='client'||req.auth.preview)return reply.code(403).send({error:'Sign in to your client hub to start a tech pack'});
  const project=(await pool.query(`select pr.*,c.name client_name from projects pr join clients c on c.id=pr.client_id
    where pr.id=$1 and pr.client_id=$2 and pr.archived_at is null and pr.status not in ('archive','archived')`,[req.params.id,req.auth.clientId])).rows[0];
  if(!project)return reply.code(404).send({error:'Project not found'});
  return startHubDraft(req,reply,{project});
});
// From the hub home: pick an existing project or name a new one.
app.post('/v1/tech-packs',{preHandler:authenticate,bodyLimit:16_000_000},async(req,reply)=>{
  if(req.auth.role!=='client'||req.auth.preview)return reply.code(403).send({error:'Sign in to your client hub to start a tech pack'});
  const projectId=String(req.body?.projectId||'').trim();let project=null;
  if(projectId&&!/^[0-9a-f-]{36}$/i.test(projectId))return reply.code(404).send({error:'Project not found'});
  if(projectId){project=(await pool.query(`select pr.*,c.name client_name from projects pr join clients c on c.id=pr.client_id
    where pr.id=$1 and pr.client_id=$2 and pr.archived_at is null and pr.status not in ('archive','archived')`,[projectId,req.auth.clientId])).rows[0];if(!project)return reply.code(404).send({error:'Project not found'})}
  return startHubDraft(req,reply,{project,newProjectName:req.body?.newProject});
});
app.get('/v1/products/:id/tech-pack/draft',{preHandler:authenticate},async(req,reply)=>{
  if(req.auth.role!=='client')return reply.code(403).send({error:'Client drafts are edited from the client hub'});
  const row=await loadClientDraft(req.params.id,req.auth.clientId);if(!row)return reply.code(404).send({error:'Tech pack draft not found'});
  const view=draftView(row);view.techPack.loop=await latestLoop(row.id);view.loopEnabled=LOOP_ON();return view;
});
app.put('/v1/products/:id/tech-pack/draft',{preHandler:authenticate,bodyLimit:40_000_000},async(req,reply)=>{
  if(req.auth.role!=='client'||req.auth.preview)return reply.code(403).send({error:'Client drafts are edited from the client hub'});
  const row=await loadClientDraft(req.params.id,req.auth.clientId);if(!row)return reply.code(404).send({error:'Tech pack draft not found'});
  if(row.status!=='draft')return reply.code(409).send({error:'This tech pack has been submitted to Future Basics — ask them to reopen it if you need changes'});
  // A save with no pack in it must never blank the draft (normalizeTechPack turns nothing into an empty template).
  const sent=req.body?.data;if(!sent||typeof sent!=='object'||Array.isArray(sent))return reply.code(400).send({error:'Nothing to save — reload the page and try again'});
  // A page opened before the assistant finished, or in another tab, holds an older pack: saving it would wipe what landed since.
  if(req.body.baseEtag&&packEtag(row)&&Math.abs(new Date(req.body.baseEtag).getTime()-new Date(packEtag(row)).getTime())>5)
    return reply.code(409).send({error:'This draft changed in another tab, or the assistant just finished it. Reload to see the latest — what you typed on this page was not saved.',code:'STALE'});
  const data=await keepFreshViews(row.id,normalizeTechPack(sent));
  const updated=(await pool.query(`update tech_packs set data=$2,updated_by=$3,updated_at=now() where id=$1 returning *`,[row.id,data,UUID_RE.test(String(req.auth.sub||''))?req.auth.sub:null])).rows[0];
  if(data.style.styleName&&data.style.styleName!==row.title)await pool.query('update products set title=$2,updated_at=now() where id=$1',[row.product_id,data.style.styleName.slice(0,200)]);
  await syncCardQuietly(row.product_id,data);
  return draftView({...row,...updated,title:data.style.styleName||row.title});
});
// ---- Flag a line, say what is wrong: the design assistant changes that one line, or says why it will not. Every change can be undone. ----
// The client flags lines of their own draft (while it is still theirs); staff flag lines of any pack that is not yet published. Same limits as the exchange between the assistants:
// descriptive fields only, checked against what the field holds now. Nothing here touches measurements, sizes, care, compliance, artwork or labels.
const flagView=r=>({id:r.id,section:r.section,index:r.row_index,sketch:r.sketch,target:r.target,note:r.note,say:r.say||'',outcome:r.outcome,by:r.author_role,at:r.created_at,undone:Boolean(r.undone_at),
  changes:(r.changes||[]).map(c=>({id:c.id,path:c.path,label:c.label,from:c.from,to:c.to,reason:c.reason,undone:Boolean(c.undone)}))});
async function flagContext(req,reply,admin){
  if(!UUID_RE.test(String(req.params.id))){reply.code(404).send({error:'Tech pack not found'});return null}
  if(admin){
    const ctx=await loadAdminTechPack(req.params.id);if(!ctx||!ctx.techPack){reply.code(404).send({error:'Tech pack not found'});return null}
    if(ctx.techPack.published_at){reply.code(409).send({error:'This version is published: it cannot be changed. Start the next version first'});return null}
    return {row:ctx.techPack,clientId:ctx.product.client_id,clientName:ctx.product.client_name,title:ctx.product.title,admin:true};
  }
  if(req.auth.role!=='client'||req.auth.preview){reply.code(403).send({error:'Sign in to your client hub to flag a line'});return null}
  const row=await loadClientDraft(req.params.id,req.auth.clientId);if(!row){reply.code(404).send({error:'Tech pack draft not found'});return null}
  if(row.status!=='draft'){reply.code(409).send({error:'This tech pack has been submitted to Future Basics: ask them to reopen it if you need changes'});return null}
  return {row,clientId:row.client_id,clientName:row.client_name,title:row.title,admin:false};
}
for(const admin of [false,true]){
  const base=admin?'/v1/admin/products/:id/tech-pack':'/v1/products/:id/tech-pack',pre=admin?[authenticate,adminOnly]:authenticate;
  app.post(base+'/flag',{preHandler:pre},async(req,reply)=>{
    const ctx=await flagContext(req,reply,admin);if(!ctx)return;
    const b=req.body||{},note=String(b.note||'').replace(/\s+/g,' ').trim().slice(0,600),section=String(b.section||'');
    if(!FLAG_SECTIONS.includes(section))return reply.code(400).send({error:'That part of the pack cannot be flagged here'});
    if(note.length<3)return reply.code(400).send({error:'Say what is wrong with it'});
    if(!aiEnabled())return reply.code(503).send({error:'The design assistant is not available just now: change the line yourself, or message Future Basics'});
    if(!throttle(`flag:${ctx.row.id}`,{limit:20,windowMs:3600_000}))return reply.code(429).send({error:'That is a lot of flags in a row: give it a little while, or edit the lines yourself'});
    const target={section,index:Number.isInteger(Number(b.index))?Number(b.index):0,sketch:Number.isInteger(Number(b.sketch))?Number(b.sketch):0};
    const pack=normalizeTechPack(ctx.row.data),found=flagRow(pack,target);if(!found)return reply.code(404).send({error:'That line is not in the pack any more: reload and try again'});
    let r;try{r=await reviseFlag({pack,target,note,photos:packPhotos(pack)})}catch(e){app.log.warn({err:String(e.message||e).slice(0,300),packId:ctx.row.id},'flag not answered');return reply.code(e.statusCode||502).send({error:e.statusCode===404?e.message:'The design assistant could not look at that just now. Try again in a moment, or change the line yourself.'})}
    const db=await pool.connect();let applied=[],skipped=[],saved,flag;
    try{
      await db.query('begin');
      const live=(await db.query('select data,status,published_at from tech_packs where id=$1 for update',[ctx.row.id])).rows[0];
      if(live.published_at||(!admin&&live.status!=='draft')){await db.query('rollback');return reply.code(409).send({error:'This pack was sent or published while the assistant was looking at it, so nothing was changed'})}
      const done=applyChanges(live.data,r.changes);applied=done.applied;skipped=done.skipped;
      if(applied.length)saved=(await db.query('update tech_packs set data=$2,updated_at=now() where id=$1 returning *',[ctx.row.id,done.pack])).rows[0];
      else saved=(await db.query('select * from tech_packs where id=$1',[ctx.row.id])).rows[0];
      const say=skipped.length&&!applied.length&&r.changes.length?`${r.say} (That line changed while I was looking, so I left it exactly as it is.)`:r.say;
      flag=(await db.query(`insert into tech_pack_flags(tech_pack_id,product_id,client_id,author_id,author_role,section,row_index,sketch,target,note,say,changes,outcome,model) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) returning *`,
        [ctx.row.id,ctx.row.product_id,ctx.clientId,req.auth.sub||null,admin?'admin':'client',section,section==='style'?null:target.index,section==='callouts'?target.sketch:null,found.label,note,say,JSON.stringify(applied),applied.length?'changed':'kept',r.model])).rows[0];
      await db.query('commit');
    }catch(e){await db.query('rollback').catch(()=>{});throw e}finally{db.release()}
    if(applied.length&&ctx.row.initiated_by==='client')await syncCardQuietly(ctx.row.product_id,saved.data);
    if(!admin)await pool.query(`insert into notifications(client_id,type,title,entity_type,entity_id) values($1,'tech-pack-flag',$2,'product',$3)`,[ctx.clientId,`${ctx.clientName} flagged ${found.label} on ${ctx.title}: “${note.slice(0,120)}” (${applied.length?'assistant changed it':'assistant kept it: needs a person'})`,ctx.row.product_id]).catch(()=>{});
    return reply.code(201).send({flag:flagView(flag),data:normalizeTechPack(saved.data),techPack:techPackPayload({...ctx.row,...saved})});
  });
  app.get(base+'/flags',{preHandler:pre},async(req,reply)=>{
    const ctx=await flagContext(req,reply,admin);if(!ctx)return;
    return {flags:(await pool.query('select * from tech_pack_flags where tech_pack_id=$1 order by created_at desc limit 50',[ctx.row.id])).rows.map(flagView)};
  });
  app.post(base+'/flags/:fid/undo',{preHandler:pre},async(req,reply)=>{
    const ctx=await flagContext(req,reply,admin);if(!ctx)return;if(!UUID_RE.test(String(req.params.fid)))return reply.code(404).send({error:'Not found'});
    const db=await pool.connect();let flag,saved,reverted=[],kept=[];
    try{
      await db.query('begin');
      const f=(await db.query('select * from tech_pack_flags where id=$1 and tech_pack_id=$2 for update',[req.params.fid,ctx.row.id])).rows[0];if(!f){await db.query('rollback');return reply.code(404).send({error:'Not found'})}
      const live=(await db.query('select data,status,published_at from tech_packs where id=$1 for update',[ctx.row.id])).rows[0];
      if(live.published_at||(!admin&&live.status!=='draft')){await db.query('rollback');return reply.code(409).send({error:'This pack was sent or published, so that change can no longer be undone here'})}
      const back=revertChanges(live.data,(f.changes||[]).filter(c=>!c.undone));reverted=back.reverted;kept=back.kept;
      if(!reverted.length){await db.query('rollback');return reply.code(409).send({error:'That line has been edited since, so there is nothing to undo: change it by hand if you want it back'})}
      saved=(await db.query('update tech_packs set data=$2,updated_at=now() where id=$1 returning *',[ctx.row.id,back.pack])).rows[0];
      const ids=new Set(reverted.map(c=>c.id)),changes=(f.changes||[]).map(c=>ids.has(c.id)?{...c,undone:true}:c);
      flag=(await db.query('update tech_pack_flags set changes=$2,undone_at=case when $3 then now() else undone_at end where id=$1 returning *',[f.id,JSON.stringify(changes),changes.every(c=>c.undone)])).rows[0];
      await db.query('commit');
    }catch(e){await db.query('rollback').catch(()=>{});throw e}finally{db.release()}
    if(ctx.row.initiated_by==='client')await syncCardQuietly(ctx.row.product_id,saved.data);
    return {flag:flagView(flag),reverted:reverted.map(c=>c.id),kept:kept.map(c=>c.id),data:normalizeTechPack(saved.data),techPack:techPackPayload({...ctx.row,...saved})};
  });
}
// Colourway tiles on demand: the first photo recoloured to each colourway in the pack, saved as renderings.
async function colorwayTilesFor(data){const photo=data.sketches.find(s=>s.image)?.image;if(!photo)return {error:'Add a photo under Callouts first — the tiles are made from it'};if(!data.colorways.length)return {error:'Add at least one colourway with a swatch first'};
  const tiles=await renderColorways(photo,data.colorways);if(!tiles.length)return {error:'Could not separate the product from its background in this photo — try a photo on a plain backdrop'};return {renderings:mergeColorwayTiles(data.renderings,tiles),count:tiles.length}}
// Cut-out on demand: background removed from the first photo, placed as a view and the cover rendering, tiles re-made from it.
async function cutoutForPack(data){if(!cutoutEnabled())return {error:'Background removal is not set up on the service yet'};const photo=data.sketches.find(s=>s.image&&!/^cutout-/.test(s.id))?.image;if(!photo)return {error:'Add a photo under Callouts first'};
  const c=await cutoutFromPhoto(photo);if(!c.image)return {error:`The cut-out was not clean enough to use (${c.quality.reasons.join('; ')}) — try a photo with the product on a plainer backdrop`,quality:c.quality};
  placeCutout(data,c);if(data.colorways.length&&!cwOn()){try{data.renderings=[data.renderings[0],...mergeColorwayTiles(data.renderings.slice(1),await renderColorways(c.image,data.colorways))].slice(0,6)}catch{}}return {quality:c.quality,provider:c.provider}}
app.post('/v1/products/:id/tech-pack/draft/cutout',{preHandler:authenticate},async(req,reply)=>{
  if(req.auth.role!=='client'||req.auth.preview)return reply.code(403).send({error:'Client drafts are edited from the client hub'});
  const row=await loadClientDraft(req.params.id,req.auth.clientId);if(!row)return reply.code(404).send({error:'Tech pack draft not found'});
  if(row.status!=='draft')return reply.code(409).send({error:'This tech pack has been submitted to Future Basics'});
  const data=normalizeTechPack(row.data),made=await cutoutForPack(data);if(made.error)return reply.code(400).send({error:made.error,quality:made.quality||null});
  const updated=(await pool.query(`update tech_packs set data=$2,updated_at=now() where id=$1 returning *`,[row.id,data])).rows[0];
  return {quality:made.quality,provider:made.provider,sketches:data.sketches,renderings:data.renderings,techPack:draftView({...row,...updated}).techPack};
});
app.post('/v1/admin/products/:id/tech-pack/cutout',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const ctx=await loadAdminTechPack(req.params.id);if(!ctx)return reply.code(404).send({error:'Product not found'});if(!ctx.techPack)return reply.code(409).send({error:'Save the tech pack first'});
  const data=normalizeTechPack(ctx.techPack.data),made=await cutoutForPack(data);if(made.error)return reply.code(400).send({error:made.error,quality:made.quality||null});
  const row=(await pool.query(`update tech_packs set data=$2,updated_at=now() where id=$1 returning *`,[ctx.techPack.id,data])).rows[0];
  await pool.query(`insert into activities(client_id,product_id,actor_id,type,summary,metadata) values($1,$2,$3,'tech-pack',$4,$5)`,[ctx.product.client_id,ctx.product.id,req.auth.sub,`Background removed from the reference photo for ${ctx.product.title}`,{techPackId:row.id,quality:made.quality,provider:made.provider}]).catch(()=>{});
  return {quality:made.quality,provider:made.provider,sketches:data.sketches,renderings:data.renderings,techPack:techPackPayload(row)};
});
// What the customer sees of the studio: the approved reference picture, the colourway run, the 3D model and how the assistants built the pack. Only what is finished and
// approved: a hero waiting for a person is not shown, and staff-only tools stay staff-only.
async function studioForClient(productId,clientId,{lite=false,card=false,preview=false}={}){
  const tp=(await pool.query('select id,product_id,initiated_by,published_at,version,status,submitted_at,data,published_data,ai_status,ai_reviewed_at from tech_packs where product_id=$1 and client_id=$2',[productId,clientId])).rows[0];if(!tp)return null;
  // A customer sees their own drafts and what Future Basics has published. A staff draft that is not published yet is shown only to staff previewing the hub, and says so.
  const theirs=tp.initiated_by==='client'||Boolean(tp.published_at),staffDraft=!theirs;
  if(staffDraft&&!preview)return {visible:false};
  const heroRow=(await pool.query(`select * from tech_pack_heroes where tech_pack_id=$1 and status in ('approved','ready','generating') order by (status='approved') desc,created_at desc limit 1`,[tp.id])).rows[0];
  const small=async (buf,w)=>heroThumb(buf,w,80),dataBuf=u=>{const m=/^data:image\/[a-z+]+;base64,(.+)$/i.exec(String(u||''));return m?Buffer.from(m[1],'base64'):null};
  let hero=null;if(heroRow?.status==='approved'){try{hero={image:lite?null:await small(await heroBuffer(heroRow),card?420:900),score:heroRow.candidates?.[heroRow.chosen]?.total??null,approvedAt:heroRow.approved_at,auto:Boolean(heroRow.auto_approved)}}catch{}}
  const mrow=(await pool.query(`select * from tech_pack_models where tech_pack_id=$1 and status in ('running','done') order by created_at desc limit 1`,[tp.id])).rows[0],model=mrow?await modelView(mrow,{withThumb:!lite}):null;
  const colourways=await latestColourways(tp.id),loop=await latestLoop(tp.id),pack=normalizeTechPack(tp.published_data||tp.data);
  const working=Boolean(loop?.status==='running'||heroRow?.status==='generating'||colourways?.running||model?.status==='running');
  const queued=Boolean(!heroRow&&loop?.status==='done'&&process.env.HERO_AUTO!=='off'&&heroConfig().configured&&(await studioToday()).used>=STUDIO_DAILY_PACKS());
  let tiles=lite?undefined:pack.renderings.filter(r=>/^cw-/.test(String(r.id||''))&&r.image);
  if(card&&tiles){const out=[];for(const t of tiles){const b=dataBuf(t.image);let image=t.image;if(b){try{image=await small(b,320)}catch{}}out.push({id:t.id,name:t.name,image,parts:(t.parts||[]).slice(0,8)})}tiles=out}
  // what the pack says, for the product's own page: the card's fields fall back to it when nobody has typed them into the product
  const details={category:pack.style.category||'',material:pack.style.fabricSummary||'',description:pack.style.description||'',sizes:pack.sizes||[],styleNumber:pack.style.styleNumber||'',colourways:pack.colorways.map(c=>({name:c.name,code:c.code,swatch:c.swatch}))};
  const state=tp.published_at?{label:`Tech pack v${tp.version}`,note:`Issued ${new Date(tp.published_at).toLocaleDateString()} · open to review and approve`}:tp.status==='submitted'?{label:'Tech pack · submitted',note:'With Future Basics · v1 coming for your approval'}:staffDraft?{label:'Tech pack · staff draft',note:'Not shown to the client until it is published'}:{label:'Your tech pack draft',note:'Open to add detail, then submit'};
  return {visible:true,staffDraft,state,details,lite,working,queued,assistantsUsed:tp.ai_status==='done',checkedAt:tp.ai_reviewed_at||null,hero,tiles,heroPending:Boolean(heroRow&&heroRow.status==='ready'),colourways:colourways?{status:colourways.status,running:colourways.running,progress:colourways.progress,made:colourways.made}:null,
    model:model?{id:model.id,status:model.status,progress:model.progress,triangles:model.triangles,bytes:model.bytes,thumb:model.thumb,completedAt:model.completedAt}:null,
    loop:card?null:loop?{status:loop.status,startScore:loop.startScore,finalScore:loop.finalScore,outcome:loop.outcome,events:loop.events}:null,parts:pack.parts};
}
app.get('/v1/products/:id/tech-pack/studio',{preHandler:authenticate},async(req,reply)=>{
  if(req.auth.role!=='client'||!UUID_RE.test(String(req.params.id)))return reply.code(404).send({error:'Not found'});
  const v=await studioForClient(req.params.id,req.auth.clientId,{lite:req.query?.lite==='1',card:req.query?.view==='card',preview:Boolean(req.auth.preview)});if(!v||v.visible===false)return reply.code(404).send({error:'Tech pack not found'});return v;
});
// The 3D model's own files for the customer who owns the product (the shape and its preview; a download is the same file).
app.get('/v1/products/:id/tech-pack/model/:file',{preHandler:authenticate},async(req,reply)=>{
  if(req.auth.role!=='client'||!UUID_RE.test(String(req.params.id))||!['stl','thumb'].includes(req.params.file))return reply.code(404).send({error:'Not found'});
  const m=(await pool.query(`select m.stl_file,m.thumb_file,p.title from tech_pack_models m join products p on p.id=m.product_id where m.product_id=$1 and m.client_id=$2 and m.status='done' order by m.created_at desc limit 1`,[req.params.id,req.auth.clientId])).rows[0];
  const file=req.params.file==='stl'?m?.stl_file:m?.thumb_file;if(!file)return reply.code(404).send({error:'Not found'});
  return req.params.file==='stl'?reply.type('model/stl').send(createReadStream(join(meshDir(),file))):reply.type('image/jpeg').send(createReadStream(join(meshDir(),file)));
});
app.post('/v1/products/:id/tech-pack/draft/colorways',{preHandler:authenticate},async(req,reply)=>{
  if(req.auth.role!=='client'||req.auth.preview)return reply.code(403).send({error:'Client drafts are edited from the client hub'});
  const row=await loadClientDraft(req.params.id,req.auth.clientId);if(!row)return reply.code(404).send({error:'Tech pack draft not found'});
  if(row.status!=='draft')return reply.code(409).send({error:'This tech pack has been submitted to Future Basics'});
  if(cwOn()){ // by labelled part, in the background: the page asks again until it is done
    const r=await startColourways(row,{actor:req.auth.sub,trigger:'client'});
    if(r.noColourways)return reply.code(400).send({error:'Add at least one colourway with a colour first'});
    if(r.noPhoto)return reply.code(400).send({error:'Add a photo under Callouts first: the pictures are drawn from it'});
    if(r.limited)return reply.code(429).send({error:r.limited});
    if(r.id&&!r.already)setImmediate(()=>runColourways(r.id));
    return reply.code(202).send({started:true,id:r.id});
  }
  const data=normalizeTechPack(row.data),made=await colorwayTilesFor(data);if(made.error)return reply.code(400).send({error:made.error});
  data.renderings=made.renderings;const updated=(await pool.query(`update tech_packs set data=$2,updated_at=now() where id=$1 returning *`,[row.id,data])).rows[0];
  return {count:made.count,renderings:data.renderings,techPack:draftView({...row,...updated}).techPack};
});
app.get('/v1/products/:id/tech-pack/draft/colourways',{preHandler:authenticate},async(req,reply)=>{
  if(req.auth.role!=='client'||req.auth.preview)return reply.code(403).send({error:'Client drafts are edited from the client hub'});
  const row=await loadClientDraft(req.params.id,req.auth.clientId);if(!row)return reply.code(404).send({error:'Tech pack draft not found'});
  return {run:await latestColourways(row.id),renderings:normalizeTechPack(row.data).renderings,parts:normalizeTechPack(row.data).parts,heroViews:normalizeTechPack(row.data).sketches.filter(k=>k.hero).map(k=>({id:k.id,hero:k.hero,callouts:k.callouts.map(c=>({n:c.n,hx:c.hx,hy:c.hy,hphoto:c.hphoto}))}))};
});
app.post('/v1/products/:id/tech-pack/submit',{preHandler:authenticate},async(req,reply)=>{
  if(req.auth.role!=='client'||req.auth.preview)return reply.code(403).send({error:'Client drafts are submitted from the client hub'});
  const row=await loadClientDraft(req.params.id,req.auth.clientId);if(!row)return reply.code(404).send({error:'Tech pack draft not found'});
  if(row.status!=='draft')return reply.code(409).send({error:'Already submitted to Future Basics'});
  // nothing reaches the review queue unpaid after the first pack: a locked pack (or a hand-made one past the free pack) must be unlocked first
  if(billingOn()){
    let ent=await techPackEntitlement(row.client_id,row.id);
    if(ent==='locked'&&await techPackPaymentLanded(row))ent='single';
    if(ent==='locked'){if(row.ai_status!=='locked')await pool.query(`update tech_packs set ai_status='locked' where id=$1 and (ai_status is null or ai_status='failed')`,[row.id]);
      return reply.code(402).send({error:'Unlock this tech pack before submitting it — your first pack was on us',aiStatus:'locked',pricing:techPackPricing(),checkoutUrl:row.pay_invoice_url||null})}
    if(row.ai_status==='locked')await unlockTechPack(row); // paid or covered meanwhile: let the assistant read it as it goes to review
    else if(!row.billing)await pool.query(`update tech_packs set billing=$2 where id=$1`,[row.id,ent]);
  }
  const note=String(req.body?.note||'').trim().slice(0,1000);
  const updated=(await pool.query(`update tech_packs set status='submitted',submitted_at=now(),submitted_by=$2,updated_at=now() where id=$1 returning *`,[row.id,req.auth.sub])).rows[0];
  await recordDraftEdits(row.id,'submitted');
  await pool.query(`insert into activities(client_id,product_id,actor_id,type,summary,metadata) values($1,$2,$3,'tech-pack',$4,$5)`,
    [row.client_id,row.product_id,req.auth.sub,`${row.client_name} submitted their tech pack for ${row.title} to Future Basics`,{techPackId:row.id,note}]);
  await pool.query(`insert into notifications(client_id,type,title,entity_type,entity_id) values($1,'tech-pack',$2,'product',$3)`,[row.client_id,`${row.client_name} submitted a tech pack for ${row.title} — review and publish v1${note?' · "'+note.slice(0,120)+'"':''}`,row.product_id]);
  await flow(row.product_id,'pack-submitted',{actorId:req.auth.sub});
  await notifyStaff(`${row.client_name} submitted a tech pack — ${row.title}`,`<p><strong>${emailEscape(row.client_name)}</strong> submitted their tech pack for <strong>${emailEscape(row.title)}</strong>. Review it, finish it and publish v1 for their approval.</p>${note?`<p style="padding:14px 16px;border-left:3px solid #4bff9a;background:#f5f5f2;white-space:pre-wrap">${emailEscape(note)}</p>`:''}${hubButton(`${workHubUrl}/tech-packs/${row.product_id}`,'Open the tech pack')}`);
  startSpecCheck({...row,...updated},{trigger:'submit'}).catch(e=>app.log.warn({err:e.message},'spec check not started')); // staff see the result in the Check tab
  return draftView({...row,...updated});
});
// Future Basics can hand a submitted draft back to the client for more work.
app.post('/v1/admin/products/:id/tech-pack/reopen',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const ctx=await loadAdminTechPack(req.params.id);if(!ctx||!ctx.techPack)return reply.code(404).send({error:'Tech pack not found'});
  if(ctx.techPack.initiated_by!=='client'||ctx.techPack.published_at)return reply.code(409).send({error:'Only an unpublished client draft can be reopened'});
  const row=(await pool.query(`update tech_packs set status='draft',updated_at=now() where id=$1 returning *`,[ctx.techPack.id])).rows[0];
  await pool.query(`insert into activities(client_id,product_id,actor_id,type,summary,metadata) values($1,$2,$3,'tech-pack',$4,$5)`,[ctx.product.client_id,ctx.product.id,req.auth.sub,`Tech pack draft for ${ctx.product.title} reopened for ${ctx.product.client_name}`,{techPackId:row.id}]);
  await flow(ctx.product.id,'pack-returned',{actorId:req.auth.sub});
  return {techPack:techPackPayload(row)};
});
// Client approval: the brand signs first, from their hub. It releases the pack to Future Basics and then the factory.
const PUBLISHED_VIEW_SQL=`select tp.product_id,tp.version,tp.published_data,tp.published_at,tp.revisions,tp.verification,tp.locked_at,tp.translations,p.title,p.product_type,p.shopify_image_url,p.shopify_image_alt,c.name client_name,pr.name project_name,p.project_id
  from tech_packs tp join products p on p.id=tp.product_id join clients c on c.id=p.client_id left join projects pr on pr.id=p.project_id`;
app.post('/v1/products/:id/tech-pack/approve',{preHandler:authenticate},async(req,reply)=>{
  if(req.auth.role!=='client')return reply.code(403).send({error:'Only the client approves their tech pack'});
  const name=String(req.body?.name||'').trim().slice(0,120);if(!name)return reply.code(400).send({error:'Type your full name to approve'});
  const row=(await pool.query(`select tp.*,p.title from tech_packs tp join products p on p.id=tp.product_id where tp.product_id=$1 and tp.client_id=$2 and tp.published_at is not null`,[req.params.id,req.auth.clientId])).rows[0];
  if(!row)return reply.code(404).send({error:'Tech pack not found'});
  if(normalizeVerification(row.verification,row.version).clientSign)return reply.code(409).send({error:`Version ${row.version} is already approved`});
  const updated=await updateVerification(row.id,row.version,v=>{v.clientSign={name,at:new Date().toISOString(),by:req.auth.email||''};v.changes=null});
  if(!updated)return reply.code(409).send({error:'A new version was published — reload to review it'});
  recordDraftEdits(row.id,'approved').catch(()=>{});
  await flow(row.product_id,'pack-approved',{actorId:req.auth.sub,note:`v${row.version}`});
  await notifyStaff(`Tech pack v${row.version} approved — ${row.title}`,`<p>${emailEscape(name)} approved tech pack v${row.version} for <strong>${emailEscape(row.title)}</strong>. Next: issue the quote.</p>${hubButton(`${workHubUrl}/tech-packs/${row.product_id}`,'Open the tech pack')}`);
  await pool.query(`insert into activities(client_id,product_id,actor_id,type,summary,metadata) values($1,$2,$3,'tech-pack',$4,$5)`,[row.client_id,row.product_id,req.auth.sub,`Tech pack v${row.version} approved by ${name}`,{techPackId:row.id,version:row.version}]);
  await pool.query(`insert into notifications(client_id,type,title,entity_type,entity_id) values($1,'tech-pack',$2,'product',$3)`,[row.client_id,`${name} approved tech pack v${row.version} for ${row.title} — ready for your signature`,row.product_id]);
  factoriesAfterClientApproval(row.id,row.title);
  return publishedTechPackView((await pool.query(`${PUBLISHED_VIEW_SQL} where tp.id=$1`,[row.id])).rows[0],{audience:'client'});
});
// ---- Future Basics records the client's approval when they gave it another way (an email, a call, WeChat) and have not pressed the button themselves, so their project is never stuck ----
// It says who recorded it, for whom and how it was given; the client is told and can undo it until Future Basics has signed.
const staffApproval=sig=>/^Future Basics \(/.test(String(sig?.by||''));
app.post('/v1/admin/products/:id/tech-pack/client-approval',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const ctx=await loadAdminTechPack(req.params.id);if(!ctx?.techPack?.published_at)return reply.code(409).send({error:'Publish the tech pack first'});
  if(ctx.techPack.locked_at)return reply.code(409).send({error:'This tech pack is signed and locked'});
  const cur=normalizeVerification(ctx.techPack.verification,ctx.techPack.version),tp=ctx.techPack;
  if(req.body?.undo===true){
    if(!cur.clientSign||!staffApproval(cur.clientSign))return reply.code(409).send({error:'Only an approval recorded by Future Basics can be removed here'});
    if(cur.brandSign)return reply.code(409).send({error:'Future Basics has already signed on top of it, so it cannot be removed'});
    const u=await updateVerification(tp.id,tp.version,v=>{v.clientSign=null});if(!u)return reply.code(409).send({error:'The tech pack changed: reload and try again'});
    await pool.query(`insert into activities(client_id,product_id,actor_id,type,summary) values($1,$2,$3,'tech-pack',$4)`,[ctx.product.client_id,ctx.product.id,req.auth.sub,`Approval recorded for the client on v${tp.version} was removed`]).catch(()=>{});
    return {techPack:techPackPayload(u)};
  }
  if(cur.clientSign)return reply.code(409).send({error:`Version ${tp.version} is already approved by ${cur.clientSign.name}`});
  const name=String(req.body?.name||'').trim().slice(0,120),how=String(req.body?.how||'').replace(/\s+/g,' ').trim().slice(0,200);
  if(!name)return reply.code(400).send({error:'Type the name of the person at the client who approved it'});
  if(!how)return reply.code(400).send({error:'Say how they approved it, e.g. "email from Jane, 10 Oct", so the record shows where it came from'});
  const u=await updateVerification(tp.id,tp.version,v=>{v.clientSign={name,at:new Date().toISOString(),by:`Future Basics (${req.auth.email||'staff'}) for ${name}: ${how}`};v.changes=null});
  if(!u)return reply.code(409).send({error:'A new version was published: reload and try again'});
  recordDraftEdits(tp.id,'approved').catch(()=>{});
  await flow(ctx.product.id,'pack-approved',{actorId:req.auth.sub,note:`v${tp.version} (recorded by Future Basics: ${how})`});
  await pool.query(`insert into activities(client_id,product_id,actor_id,type,summary,metadata) values($1,$2,$3,'tech-pack',$4,$5)`,[ctx.product.client_id,ctx.product.id,req.auth.sub,`Tech pack v${tp.version} approval recorded by Future Basics for ${name} (${how})`,{techPackId:tp.id,version:tp.version,onBehalf:true}]).catch(()=>{});
  await pool.query(`insert into notifications(client_id,type,title,entity_type,entity_id) values($1,'tech-pack',$2,'product',$3)`,[ctx.product.client_id,`Future Basics recorded your approval of tech pack v${tp.version} for ${ctx.product.title} (${how}). If that is not right, open the tech pack and undo it.`,ctx.product.id]).catch(()=>{});
  factoriesAfterClientApproval(tp.id,ctx.product.title);
  return reply.code(201).send({techPack:techPackPayload(u)});
});
// The client says an approval recorded for them was not theirs: it is removed, and Future Basics is told.
app.post('/v1/products/:id/tech-pack/approval/undo',{preHandler:authenticate},async(req,reply)=>{
  if(req.auth.role!=='client'||req.auth.preview)return reply.code(403).send({error:'Only the client can do this'});
  const row=(await pool.query(`select tp.*,p.title from tech_packs tp join products p on p.id=tp.product_id where tp.product_id=$1 and tp.client_id=$2 and tp.published_at is not null`,[req.params.id,req.auth.clientId])).rows[0];
  if(!row)return reply.code(404).send({error:'Tech pack not found'});
  const cur=normalizeVerification(row.verification,row.version);
  if(!cur.clientSign||!staffApproval(cur.clientSign))return reply.code(409).send({error:'There is no approval recorded for you by Future Basics on this version'});
  if(cur.brandSign||row.locked_at)return reply.code(409).send({error:'Future Basics has already signed on top of it. Message us and we will sort it out.'});
  const u=await updateVerification(row.id,row.version,v=>{v.clientSign=null});if(!u)return reply.code(409).send({error:'A new version was published: reload to review it'});
  await pool.query(`insert into activities(client_id,product_id,actor_id,type,summary) values($1,$2,$3,'tech-pack',$4)`,[row.client_id,row.product_id,req.auth.sub,`The client removed the approval Future Basics had recorded for them on v${row.version}`]).catch(()=>{});
  await notifyStaff(`Approval undone — ${row.title}`,`<p>The client says the approval recorded for them on tech pack v${row.version} for <strong>${emailEscape(row.title)}</strong> was not theirs, and removed it. Check with them before going further.</p>${hubButton(`${workHubUrl}/tech-packs/${row.product_id}`,'Open the tech pack')}`).catch(()=>{});
  return publishedTechPackView((await pool.query(`${PUBLISHED_VIEW_SQL} where tp.id=$1`,[row.id])).rows[0],{audience:'client'});
});
// The client asks for changes to a published version instead of approving it. The note goes to Future Basics (console notice and
// the project thread); the next publish is a new version, which the client approves again.
app.post('/v1/products/:id/tech-pack/changes',{preHandler:authenticate},async(req,reply)=>{
  if(req.auth.role!=='client'||req.auth.preview)return reply.code(403).send({error:'Only the client asks for changes to their tech pack'});
  const notes=String(req.body?.notes||'').trim().slice(0,2000);if(notes.length<3)return reply.code(400).send({error:'Say what should change'});
  const row=(await pool.query(`select tp.*,p.title,p.project_id,c.name client_name from tech_packs tp join products p on p.id=tp.product_id join clients c on c.id=p.client_id
    where tp.product_id=$1 and tp.client_id=$2 and tp.published_at is not null`,[req.params.id,req.auth.clientId])).rows[0];
  if(!row)return reply.code(404).send({error:'Tech pack not found'});
  if(normalizeVerification(row.verification,row.version).clientSign)return reply.code(409).send({error:`Version ${row.version} is already approved — message Future Basics in the project thread to change it`});
  const updated=await updateVerification(row.id,row.version,v=>{v.changes={notes,at:new Date().toISOString(),by:req.auth.email||''}});
  if(!updated)return reply.code(409).send({error:'A new version was published — reload to review it'});
  await flow(row.product_id,'pack-changes-requested',{actorId:req.auth.sub,note:`v${row.version}`});
  const text=`Changes requested on tech pack v${row.version} for ${row.title}: ${notes}`;
  await pool.query(`insert into activities(client_id,product_id,actor_id,type,summary,metadata) values($1,$2,$3,'tech-pack',$4,$5)`,[row.client_id,row.product_id,req.auth.sub,text,{techPackId:row.id,version:row.version}]);
  await pool.query(`insert into notifications(client_id,type,title,entity_type,entity_id) values($1,'tech-pack',$2,'product',$3)`,[row.client_id,`${row.client_name} asked for changes to tech pack v${row.version} for ${row.title} — edit and publish v${row.version+1}`,row.product_id]);
  if(row.project_id)await pool.query(`insert into project_messages(project_id,client_id,author_id,author_role,body) values($1,$2,$3,'client',$4)`,[row.project_id,row.client_id,req.auth.sub,text]);
  await notifyStaff(`${row.client_name} asked for changes to ${row.title} (v${row.version})`,`<p><strong>${emailEscape(row.client_name)}</strong> asked for changes to tech pack v${row.version} for <strong>${emailEscape(row.title)}</strong>:</p><p style="padding:14px 16px;border-left:3px solid #4bff9a;background:#f5f5f2;white-space:pre-wrap">${emailEscape(notes)}</p>${hubButton(`${workHubUrl}/tech-packs/${row.product_id}`,'Open the tech pack')}`);
  return publishedTechPackView((await pool.query(`${PUBLISHED_VIEW_SQL} where tp.id=$1`,[row.id])).rows[0],{audience:'client'});
});
// Factory link: resolves a token to the published pack, or the reason it cannot be opened.
// A factory sees the latest version the client approved. When a newer version is still waiting on the client, the link keeps showing
// the approved one, read-only (held: true), so a factory never acts on a version the client has not signed.
async function loadShareByToken(token){
  const found=await loadShareRow(token);if(found.error)return found;
  const row=found.row;
  if(row.share_kind==='quote')return {row:{...row,quote:true}};
  if(row.client_slug==='future-basics'||normalizeVerification(row.verification,row.version).clientSign)return {row};
  const approved=(await pool.query(`select version,data,verification,published_at,locked_at from tech_pack_versions where tech_pack_id=$1 and version<$2 and verification->'clientSign'->>'name' is not null order by version desc limit 1`,[row.id,row.version])).rows[0];
  if(!approved)return {error:{code:409,message:`Version ${row.version} of this tech pack is waiting for ${row.client_name}'s approval. Future Basics will send the link again once it is approved.`}};
  return {row:{...row,version:approved.version,published_data:approved.data,verification:approved.verification,published_at:approved.published_at,locked_at:approved.locked_at,held:true,newerVersion:row.version}};
}
async function loadShareRow(token){
  const row=(await pool.query(`select s.id share_id,s.label share_label,s.kind share_kind,s.include_model share_model,s.email share_email,s.supplier_id share_supplier,s.expires_at,s.revoked_at,tp.id,tp.product_id,tp.client_id,tp.version,tp.published_data,tp.published_at,tp.revisions,tp.verification,tp.locked_at,tp.translations,
    p.title,p.product_type,p.shopify_image_url,p.shopify_image_alt,c.name client_name,c.slug client_slug,pr.name project_name
    from tech_pack_shares s join tech_packs tp on tp.id=s.tech_pack_id join products p on p.id=tp.product_id join clients c on c.id=p.client_id left join projects pr on pr.id=p.project_id
    where s.token_hash=$1`,[hash(String(token||''))])).rows[0];
  if(!row||!row.published_at)return {error:{code:404,message:'This tech pack link is not valid'}};
  if(row.revoked_at)return {error:{code:410,message:'This tech pack link has been revoked'}};
  if(row.expires_at&&new Date(row.expires_at)<new Date())return {error:{code:410,message:'This tech pack link has expired'}};
  return {row};
}
// The link a factory passes to other factories: the fair page opened on the factory door. When we know which factory is sharing it, the code is carried
// in the link so staff can see who referred whom. (The pack's own link is never what is shared: it is private to that factory.)
async function fairLinkFor(supplierId){
  const p=supplierId?(await pool.query('select code from partners where supplier_id=$1 limit 1',[supplierId])).rows[0]:null;
  return `${clientHubUrl}/fair?side=factory${p?`&src=ff-${String(p.code).toLowerCase()}`:''}`;
}
app.get('/v1/tp/:token',async(req,reply)=>{
  const {row,error}=await loadShareByToken(req.params.token);if(error)return reply.code(error.code).send({error:error.message});
  await pool.query('update tech_pack_shares set view_count=view_count+1,last_viewed_at=now() where id=$1',[row.share_id]);
  if(row.quote){ // a quotation link: the pack, without the client's name, signatures or the staff's notes, and the factory's own quote if it already sent one;
    // what changed in each version stays (without who changed it), so a factory asked to quote again sees why
    const clean={...row,client_name:'',project_name:null,verification:emptyVerification(row.version),revisions:(Array.isArray(row.revisions)?row.revisions:[]).map(r=>({version:r.version,at:r.at,changes:r.changes||[]})),published_data:{...normalizeTechPack(row.published_data),style:{...normalizeTechPack(row.published_data).style,designer:''}}};
    const mine=(await pool.query('select * from factory_quotes where share_id=$1',[row.share_id])).rows[0];
    return {...publishedTechPackView(clean,{audience:'factory',shareLabel:row.share_label,translations:translationsForPack(row,row.published_data)}),quoteMode:true,quote:mine?quoteRow(mine):null,quoteDefaults:{company:row.share_label,email:row.share_email||''},model:await factoryModel(row),fairLink:await fairLinkFor(row.share_supplier)};
  }
  const view=publishedTechPackView(row,{audience:'factory',shareLabel:row.share_label,translations:translationsForPack(row,row.published_data)});
  const withModel={...view,model:await factoryModel(row),fairLink:await fairLinkFor(row.share_supplier)};
  return row.held?{...withModel,held:true,notice:`This is version ${row.version}, the one ${row.client_name} approved. Version ${row.newerVersion} is waiting for their approval, so this page is read-only until then.`}:withModel;
});
// The 3D shape reaches a factory only through a link staff switched it on for: a preview and a size, and the file itself through the same link.
async function factoryModel(row){
  if(!row.share_model)return null;
  const m=(await pool.query(`select * from tech_pack_models where tech_pack_id=$1 and status='done' and stl_file is not null order by created_at desc limit 1`,[row.id])).rows[0];if(!m)return null;
  const v=await modelView(m,{withThumb:true});return {id:v.id,triangles:v.triangles,bytes:v.bytes,thumb:v.thumb,completedAt:v.completedAt};
}
app.get('/v1/tp/:token/model/:file',async(req,reply)=>{
  if(!['stl','thumb'].includes(req.params.file))return reply.code(404).send({error:'Not found'});
  const {row,error}=await loadShareByToken(req.params.token);if(error)return reply.code(error.code).send({error:error.message});
  if(!row.share_model)return reply.code(404).send({error:'The 3D shape is not part of this link'});
  const m=(await pool.query(`select stl_file,thumb_file from tech_pack_models where tech_pack_id=$1 and status='done' order by created_at desc limit 1`,[row.id])).rows[0];
  const file=req.params.file==='stl'?m?.stl_file:m?.thumb_file;if(!file)return reply.code(404).send({error:'Not found'});
  const safe=String(row.title||'product').replace(/[^\w]+/g,'-').replace(/^-+|-+$/g,'').slice(0,40)||'product';
  return req.params.file==='stl'?reply.type('model/stl').header('Content-Disposition',`attachment; filename="${safe}-3d.stl"`).send(createReadStream(join(meshDir(),file))):reply.type('image/jpeg').send(createReadStream(join(meshDir(),file)));
});
// The factory works the acknowledgement chain through its link: tick callouts, then countersign.
app.post('/v1/tp/:token/ack',async(req,reply)=>{
  if(!factoryActionsOn())return reply.code(403).send({error:FACTORY_VIEW_ONLY});
  const {row,error}=await loadShareByToken(req.params.token);if(error)return reply.code(error.code).send({error:error.message});
  if(row.quote)return reply.code(403).send({error:'This link is for quotations only: send your quote from the Quote tab'});
  if(row.held)return reply.code(409).send({error:`A newer version is waiting for ${row.client_name}'s approval — nothing can be acknowledged until then`});
  if(row.locked_at)return reply.code(409).send({error:'This tech pack is signed and locked'});
  // one callout, or `keys`: everything still open in one go (a factory that has read the whole pack should not press a button forty times)
  const keys=Array.isArray(req.body?.keys)?req.body.keys.slice(0,400).map(k=>String(k).slice(0,60)):[String(req.body?.key||'').slice(0,60)],acknowledged=req.body?.acknowledged!==false;
  const knownKeys=new Set(techPackReadiness(normalizeTechPack(row.published_data),normalizeVerification(row.verification,row.version)).callouts.map(c=>c.key));
  if(!keys.length||keys.some(k=>!knownKeys.has(k)))return reply.code(400).send({error:'Unknown callout'});
  const updated=await updateVerification(row.id,row.version,v=>{for(const key of keys){if(acknowledged)v.acks[key]=v.acks[key]||{by:row.share_label,at:new Date().toISOString()};else delete v.acks[key]}});
  if(!updated)return reply.code(409).send({error:'A new version of this tech pack was published — reload to see it'});
  return publishedTechPackView({...row,verification:updated.verification,locked_at:updated.locked_at},{audience:'factory',shareLabel:row.share_label});
});
// The factory says a sample is on its way: the sample's status turns to sent with its tracking, in the pack the team works on and in the version the
// factory reads, and the team is told (the sample review follows when it arrives)
app.post('/v1/tp/:token/sample',async(req,reply)=>{
  if(!factoryActionsOn())return reply.code(403).send({error:FACTORY_VIEW_ONLY});
  const {row,error}=await loadShareByToken(req.params.token);if(error)return reply.code(error.code).send({error:error.message});
  if(row.quote)return reply.code(403).send({error:'This link is for quotations only'});
  const stage=String(req.body?.stage||'').slice(0,60),tracking=String(req.body?.tracking||'').replace(/\s+/g,' ').trim().slice(0,80);
  const pub=normalizeTechPack(row.published_data),i=pub.sampling.findIndex(r=>r.stage===stage);if(i<0)return reply.code(404).send({error:'That sample is not on this tech pack'});
  if(['approved'].includes(pub.sampling[i].status))return reply.code(409).send({error:'That sample is already approved'});
  const mark=d=>{const x=normalizeTechPack(d),j=x.sampling.findIndex(r=>r.stage===stage);if(j>=0){x.sampling[j].status='sent';x.sampling[j].tracking=tracking||x.sampling[j].tracking;x.sampling[j].sentAt=x.sampling[j].sentAt||new Date().toISOString().slice(0,10)}return x};
  const tp=(await pool.query('select data,published_data from tech_packs where id=$1',[row.id])).rows[0];
  await pool.query('update tech_packs set data=$2,published_data=$3 where id=$1',[row.id,mark(tp.data),mark(tp.published_data)]);
  const summary=`${row.share_label} sent the ${stage} for ${row.title}${tracking?` (tracking ${tracking})`:''}`;
  await pool.query(`insert into activities(client_id,product_id,type,summary,metadata) values($1,$2,'tech-pack',$3,$4)`,[row.client_id,row.product_id,summary,{techPackId:row.id,shareId:row.share_id,stage,tracking}]).catch(()=>{});
  await notifyStaff(`Sample sent: ${row.share_label} · ${row.title}`,`<p><strong>${emailEscape(row.share_label)}</strong> sent the <strong>${emailEscape(stage)}</strong> for <strong>${emailEscape(row.title)}</strong>${tracking?` (tracking ${emailEscape(tracking)})`:''}. Review it on the tech pack under Samples when it arrives.</p>`).catch?.(()=>{});
  const fresh=(await loadShareByToken(req.params.token)).row;
  return publishedTechPackView(fresh,{audience:'factory',shareLabel:fresh.share_label});
});
const quoteRow=q=>({byStaff:Boolean(q.entered_by),id:q.id,shareId:q.share_id,version:q.version,company:q.company,contactName:q.contact_name,email:q.email,wechat:q.wechat,phone:q.phone,currency:q.currency,tiers:q.tiers||[],moq:q.moq,sampleCost:q.sample_cost==null?null:Number(q.sample_cost),sampleDays:q.sample_days,leadDays:q.lead_days,tooling:q.tooling==null?null:Number(q.tooling),incoterm:q.incoterm,paymentTerms:q.payment_terms,validUntil:q.valid_until?String(q.valid_until).slice(0,10):null,notes:q.notes,revisions:(q.history||[]).length,createdAt:q.created_at,updatedAt:q.updated_at});
// A quotation is saved the same way whoever it comes from: the factory through its link, or Future Basics typing in what the factory sent another way (staff = {id,email}).
async function saveFactoryQuote(row,q,staff=null){
  const prev=(await pool.query('select * from factory_quotes where share_id=$1',[row.share_id])).rows[0];
  let saved;
  if(prev){
    const history=[...(prev.history||[]),{at:prev.updated_at,version:prev.version,currency:prev.currency,tiers:prev.tiers,moq:prev.moq,sample_cost:prev.sample_cost,lead_days:prev.lead_days,tooling:prev.tooling}].slice(-20);
    saved=(await pool.query(`update factory_quotes set version=$2,company=$3,contact_name=$4,email=$5,wechat=$6,phone=$7,currency=$8,tiers=$9,moq=$10,sample_cost=$11,sample_days=$12,lead_days=$13,tooling=$14,incoterm=$15,payment_terms=$16,valid_until=$17,notes=$18,history=$19,updated_at=now() where id=$1 returning *`,
      [prev.id,row.version,q.company||row.share_label,q.contactName,q.email,q.wechat,q.phone,q.currency,JSON.stringify(q.tiers),q.moq,q.sampleCost,q.sampleDays,q.leadDays,q.tooling,q.incoterm,q.paymentTerms,q.validUntil,q.notes,JSON.stringify(history)])).rows[0];
  }else saved=(await pool.query(`insert into factory_quotes(share_id,tech_pack_id,version,company,contact_name,email,wechat,phone,currency,tiers,moq,sample_cost,sample_days,lead_days,tooling,incoterm,payment_terms,valid_until,notes)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19) returning *`,[row.share_id,row.id,row.version,q.company||row.share_label,q.contactName,q.email,q.wechat,q.phone,q.currency,JSON.stringify(q.tiers),q.moq,q.sampleCost,q.sampleDays,q.leadDays,q.tooling,q.incoterm,q.paymentTerms,q.validUntil,q.notes])).rows[0];
  saved=(await pool.query('update factory_quotes set entered_by=$2 where id=$1 returning *',[saved.id,staff?.id||null])).rows[0];
  await labAssembly.learnFromQuote(saved).catch(e=>app.log.warn({err:e.message},'cost calibration: the quote could not be learnt from')); // an engineered product's quote calibrates the engine's costs (src/lab-cost-calibration.js)
  const first=q.tiers[0],summary=`${staff?`Future Basics recorded ${row.share_label}'s ${prev?'revised quote':'quote'}`:`${row.share_label} ${prev?'revised its quote':'quoted'}`} for ${row.title}: ${q.currency} ${first.unit} at ${first.qty}${q.moq?`, MOQ ${q.moq}`:''}${q.leadDays?`, ${q.leadDays} days`:''}`;
  await pool.query(`insert into activities(client_id,product_id,type,summary,metadata) values($1,$2,'tech-pack',$3,$4)`,[row.client_id,row.product_id,summary,{techPackId:row.id,quoteId:saved.id,shareId:row.share_id}]).catch(()=>{});
  await pool.query(`insert into notifications(client_id,type,title,entity_type,entity_id) values($1,'factory-quote',$2,'product',$3)`,[row.client_id,summary,row.product_id]).catch(()=>{});
  if(!staff)await notifyStaff(`${prev?'Revised quote':'New quote'}: ${row.share_label} · ${row.title}`,`<p><strong>${emailEscape(row.share_label)}</strong> ${prev?'revised its quotation':'sent a quotation'} for <strong>${emailEscape(row.title)}</strong>.</p><p>${emailEscape(q.currency)} ${first.unit} at ${first.qty} units${q.moq?` · MOQ ${q.moq}`:''}${q.leadDays?` · ${q.leadDays} days`:''}</p><p>Compare it with the others in the tech pack's Sign tab.</p>`).catch(()=>{});
  return {saved,prev};
}
// A factory sends (or revises) its quotation through its link: free, no account. Staff are told; earlier versions of the same factory's quote are kept.
app.post('/v1/tp/:token/quote',async(req,reply)=>{
  if(!factoryActionsOn())return reply.code(403).send({error:FACTORY_VIEW_ONLY});
  if(!throttle(`quote:${req.params.token}`,{limit:30,windowMs:3600_000}))return reply.code(429).send({error:'Too many sends from this link. Please try again in an hour.'});
  const {row,error}=await loadShareByToken(req.params.token);if(error)return reply.code(error.code).send({error:error.message});
  if(!row.quote)return reply.code(403).send({error:'This link is not for quotations'});
  const c=cleanQuote(req.body||{});if(c.error)return reply.code(400).send({error:c.error});const q=c.q;
  const {saved,prev}=await saveFactoryQuote(row,q);
  return reply.code(prev?200:201).send({quote:quoteRow(saved)});
});
// ---- Future Basics acts for a factory that does not use its page, so a client's project never waits on it ----
async function loadShareForStaff(id){
  if(!UUID_RE.test(String(id)))return null;
  return (await pool.query(`select s.id share_id,s.label share_label,s.kind,s.revoked_at,s.waived_at,tp.id,tp.version,tp.client_id,tp.product_id,p.title from tech_pack_shares s join tech_packs tp on tp.id=s.tech_pack_id join products p on p.id=tp.product_id where s.id=$1`,[id])).rows[0]||null;
}
// Type in the quotation a factory sent another way (WeChat, email, at the booth). It is marked as entered by Future Basics and says how it arrived.
app.post('/v1/admin/tech-pack-shares/:id/quote',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const row=await loadShareForStaff(req.params.id);if(!row)return reply.code(404).send({error:'Quotation link not found'});
  if(row.kind!=='quote')return reply.code(409).send({error:'This link is not for quotations'});
  if(row.revoked_at)return reply.code(409).send({error:'This link was revoked: make a new one first'});
  const how=String(req.body?.how||'').replace(/\s+/g,' ').trim().slice(0,200);if(!how)return reply.code(400).send({error:'Say how you got it, e.g. "WeChat, 10 Oct", so the record shows where it came from'});
  const c=cleanQuote(req.body||{},{requireContact:false});if(c.error)return reply.code(400).send({error:c.error});
  const q={...c.q,notes:[c.q.notes,`Entered by Future Basics from: ${how}`].filter(Boolean).join('\n').slice(0,1500)};
  const {saved,prev}=await saveFactoryQuote(row,q,{id:req.auth.sub,email:req.auth.email||''});
  return reply.code(prev?200:201).send({quote:quoteRow(saved)});
});
// Stop waiting for a quote that is not coming (or wait again): the factory's link keeps working, but it no longer holds the ball.
app.post('/v1/admin/tech-pack-shares/:id/waive',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const row=await loadShareForStaff(req.params.id);if(!row)return reply.code(404).send({error:'Link not found'});
  const on=req.body?.waived!==false;
  await pool.query('update tech_pack_shares set waived_at=case when $2 then coalesce(waived_at,now()) else null end where id=$1',[row.share_id,on]);
  await pool.query(`insert into activities(client_id,product_id,actor_id,type,summary) values($1,$2,$3,'tech-pack',$4)`,[row.client_id,row.product_id,req.auth.sub,on?`Stopped waiting for ${row.share_label}'s quote`:`Waiting for ${row.share_label}'s quote again`]).catch(()=>{});
  return {waived:on};
});
// Acknowledge the callouts, and countersign, on the factory's behalf. Each says who did it and how the factory confirmed.
async function staffFactoryCtx(req,reply){
  const ctx=await loadAdminTechPack(req.params.id);if(!ctx){reply.code(404).send({error:'Product not found'});return null}
  if(!ctx.techPack?.published_at){reply.code(409).send({error:'Publish the tech pack first'});return null}
  if(ctx.techPack.locked_at){reply.code(409).send({error:'This tech pack is signed and locked'});return null}
  return ctx;
}
const forFactory=async(ctx,body)=>String(body?.name||'').trim().slice(0,120)||(await assignmentView(ctx))?.name||'the factory';
app.post('/v1/admin/products/:id/tech-pack/factory-ack',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const ctx=await staffFactoryCtx(req,reply);if(!ctx)return;
  const who=`Future Basics for ${await forFactory(ctx,req.body)}`,r=techPackReadiness(normalizeTechPack(ctx.techPack.published_data),normalizeVerification(ctx.techPack.verification,ctx.techPack.version));
  if(!r.pendingCalloutKeys.length)return reply.code(409).send({error:'Every callout is already acknowledged'});
  const n=r.pendingCalloutKeys.length,updated=await updateVerification(ctx.techPack.id,ctx.techPack.version,v=>{for(const k of r.pendingCalloutKeys)v.acks[k]={by:who,at:new Date().toISOString()}});
  if(!updated)return reply.code(409).send({error:'The tech pack changed: reload and try again'});
  await pool.query(`insert into activities(client_id,product_id,actor_id,type,summary) values($1,$2,$3,'tech-pack',$4)`,[ctx.product.client_id,ctx.product.id,req.auth.sub,`${n} callout${n===1?'':'s'} acknowledged by Future Basics for ${await forFactory(ctx,req.body)}`]).catch(()=>{});
  return {acknowledged:n,techPack:techPackPayload(updated)};
});
// The factory said in Messages that a sample shipped: Future Basics records it (with its tracking) in the pack it works on and in the version the
// factory reads. Tracking is not part of the spec, so it is no new version.
// A graphic from the Design Lab's library onto any product's tech pack (the library page's "Put it on a product"; the pack page itself adds one the way it adds an
// upload). The pack is made first when the product has none yet.
app.get('/v1/admin/products/search',{preHandler:[authenticate,adminOnly]},async(req)=>{
  const q=String(req.query?.q||'').replace(/\s+/g,' ').trim().toLowerCase().slice(0,80);
  const rows=(await pool.query(`select p.id,p.title,c.name client_name,(tp.id is not null) has_pack from products p join clients c on c.id=p.client_id left join tech_packs tp on tp.product_id=p.id
    where c.archived_at is null and ($1='' or lower(p.title) like $2 or lower(c.name) like $2) order by lower(c.name), lower(p.title) limit 30`,[q,`%${q}%`])).rows;
  return {products:rows.map(r=>({id:r.id,title:r.title,clientName:r.client_name,hasPack:r.has_pack}))};
});
app.post('/v1/admin/products/:id/tech-pack/artwork',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  if(!UUID_RE.test(String(req.params.id))||!UUID_RE.test(String(req.body?.art||'')))return reply.code(404).send({error:'Not found'});
  const art=(await pool.query('select id,name,png,technique_id from lab_art where id=$1',[req.body.art])).rows[0];if(!art)return reply.code(404).send({error:'That graphic is not in the library'});
  const pack=await labPack(req.params.id);if(!pack)return reply.code(404).send({error:'Product not found'});
  const data=normalizeTechPack(pack.data);if(data.artwork.length>=12)return reply.code(409).send({error:'This tech pack already has 12 artworks: take one off first'});
  const image=`data:image/png;base64,${art.png.toString('base64')}`,placement=String(req.body?.placement||'').replace(/\s+/g,' ').trim().slice(0,120),widthIn=Number(req.body?.widthIn);
  const tech=art.technique_id?(await pool.query('select name from lab_techniques where id=$1',[art.technique_id])).rows[0]?.name:'';
  const item={id:`art-lib-${Date.now().toString(36)}`,name:String(art.name||'Graphic').slice(0,120),image,clear:image,source:'upload',note:`From the graphics library${tech?` · ${tech}`:''}${placement?` · ${placement}`:''}`,libraryArt:art.id,pantones:[],placements:[]};
  const sk=data.sketches.find(k=>k.view==='front'&&k.image)||data.sketches.find(k=>k.image);
  if(sk&&(placement||Number.isFinite(widthIn)))item.placements.push({sketchId:sk.id,x:.5,y:.4,w:.25,widthIn:Number.isFinite(widthIn)&&widthIn>0?widthIn:null,label:placement||'Front'});
  data.artwork=[item,...data.artwork];
  await pool.query('update tech_packs set data=$2,updated_at=now() where id=$1',[pack.id,data]);
  const prod=(await pool.query('select client_id,title from products where id=$1',[req.params.id])).rows[0];
  await pool.query(`insert into activities(client_id,product_id,actor_id,type,summary,metadata) values($1,$2,$3,'tech-pack',$4,$5)`,[prod?.client_id,req.params.id,req.auth.sub,`"${item.name}" from the graphics library added to the tech pack for ${prod?.title||'the product'}`,{techPackId:pack.id,art:art.id}]).catch(()=>{});
  return reply.code(201).send({artworkId:item.id,artwork:data.artwork.length,placed:item.placements.length>0});
});
// Every published version, kept as it was: the chain of a pack's updates (a factory that sampled from v1 can always be shown v1)
app.get('/v1/admin/products/:id/tech-pack/versions/:v',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const ctx=await loadAdminTechPack(req.params.id);if(!ctx?.techPack)return reply.code(404).send({error:'Tech pack not found'});
  const v=Number(req.params.v);if(!Number.isInteger(v)||v<1)return reply.code(400).send({error:'Which version?'});
  const row=(await pool.query('select version,data,note,published_at,locked_at from tech_pack_versions where tech_pack_id=$1 and version=$2',[ctx.techPack.id,v])).rows[0];
  if(!row)return reply.code(404).send({error:`There is no v${v} of this tech pack`});
  return {version:row.version,data:normalizeTechPack(row.data),note:row.note||'',publishedAt:row.published_at,lockedAt:row.locked_at,current:row.version===ctx.techPack.version};
});
// the sample held up against the approved design: the photos on the review go to the vision model, the findings come back onto the review
app.post('/v1/admin/products/:id/tech-pack/sampling/:i/compare',{preHandler:[authenticate,adminOnly],bodyLimit:40_000_000},async(req,reply)=>{
  const ctx=await loadAdminTechPack(req.params.id);if(!ctx?.techPack)return reply.code(404).send({error:'Tech pack not found'});
  const data=normalizeTechPack(ctx.techPack.data),i=Number(req.params.i),row=data.sampling[i];if(!Number.isInteger(i)||!row)return reply.code(404).send({error:'That sample is not on the pack'});
  row.review=row.review||{verdict:'',at:new Date().toISOString().slice(0,10),by:'',measured:{},adopt:[],corrections:[],photos:[],compare:null};
  const sent=Array.isArray(req.body?.photos)?req.body.photos.filter(p=>isInlineImage(p?.image||p)).map(p=>({image:p.image||p,label:String(p.label||'').slice(0,80)})):[];
  if(sent.length)row.review.photos=[...(row.review.photos||[]),...sent].slice(-4);
  if(!(row.review.photos||[]).length)return reply.code(422).send({error:'Add a photograph of the sample first'});
  let compare;try{compare=await compareSampleToDesign({pack:data,stage:row.stage,photos:row.review.photos.map(p=>p.image)})}catch(e){return reply.code(e.status||502).send({error:e.message})}
  row.review.compare=compare;const clean=normalizeTechPack(data);
  await pool.query('update tech_packs set data=$2,updated_at=now() where id=$1',[ctx.techPack.id,clean]);
  await pool.query(`insert into activities(client_id,product_id,actor_id,type,summary,metadata) values($1,$2,$3,'tech-pack',$4,$5)`,[ctx.product.client_id,ctx.product.id,req.auth.sub,`The ${row.stage} for ${ctx.product.title} was compared with the design: ${compare.verdict}, ${compare.findings.filter(f=>f.severity!=='ok').length} difference${compare.findings.filter(f=>f.severity!=='ok').length===1?'':'s'}`,{techPackId:ctx.techPack.id,stage:row.stage,score:compare.score}]).catch(()=>{});
  return {ok:true,review:clean.sampling[i].review,corrections:findingsToCorrections(compare.findings)};
});
app.post('/v1/admin/products/:id/tech-pack/sample-sent',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const ctx=await loadAdminTechPack(req.params.id);if(!ctx?.techPack)return reply.code(404).send({error:'Tech pack not found'});
  if(!ctx.techPack.published_at)return reply.code(409).send({error:'Publish the tech pack first: the factory has nothing to sample yet'});
  const stage=String(req.body?.stage||'').slice(0,60),tracking=String(req.body?.tracking||'').replace(/\s+/g,' ').trim().slice(0,80);
  const pub=normalizeTechPack(ctx.techPack.published_data),i=pub.sampling.findIndex(r=>r.stage===stage);if(i<0)return reply.code(404).send({error:'That sample is not on the published version'});
  if(pub.sampling[i].status==='approved')return reply.code(409).send({error:'That sample is already approved'});
  const mark=d=>{const x=normalizeTechPack(d),j=x.sampling.findIndex(r=>r.stage===stage);if(j>=0){x.sampling[j].status='sent';x.sampling[j].tracking=tracking||x.sampling[j].tracking}return x};
  const tp=(await pool.query('select data,published_data from tech_packs where id=$1',[ctx.techPack.id])).rows[0];
  await pool.query('update tech_packs set data=$2,published_data=$3 where id=$1',[ctx.techPack.id,mark(tp.data),mark(tp.published_data)]);
  await pool.query(`update tech_pack_versions set data=$3::jsonb where tech_pack_id=$1 and version=$2`,[ctx.techPack.id,ctx.techPack.version,JSON.stringify(mark(tp.published_data))]).catch(()=>{});
  await pool.query(`insert into activities(client_id,product_id,actor_id,type,summary,metadata) values($1,$2,$3,'tech-pack',$4,$5)`,[ctx.product.client_id,ctx.product.id,req.auth.sub,`The ${stage} for ${ctx.product.title} is on its way${tracking?` (tracking ${tracking})`:''}`,{techPackId:ctx.techPack.id,stage,tracking}]).catch(()=>{});
  const fresh=await loadAdminTechPack(req.params.id);
  return {ok:true,stage,tracking,techPack:techPackPayload(fresh.techPack)};
});
app.post('/v1/admin/products/:id/tech-pack/factory-sign',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const ctx=await staffFactoryCtx(req,reply);if(!ctx)return;
  const name=String(req.body?.name||'').trim().slice(0,120),how=String(req.body?.how||'').replace(/\s+/g,' ').trim().slice(0,200);
  if(!name)return reply.code(400).send({error:'Type the name of the factory or the person who confirmed'});
  if(!how)return reply.code(400).send({error:'Say how they confirmed, e.g. "WeChat, 10 Oct", so the record shows where it came from'});
  const r=techPackReadiness(normalizeTechPack(ctx.techPack.published_data),normalizeVerification(ctx.techPack.verification,ctx.techPack.version));
  if(r.factorySign)return reply.code(409).send({error:`Version ${ctx.techPack.version} is already countersigned by ${r.factorySign.name}`});
  if(!r.brandSign)return reply.code(409).send({error:'Future Basics signs the tech pack before the factory countersigns'});
  if(r.pendingCalloutKeys.length&&req.body?.ackAll!==true)return reply.code(409).send({error:`${r.pendingCalloutKeys.length} callout${r.pendingCalloutKeys.length===1?' is':'s are'} not acknowledged yet: tick "acknowledge every callout for them" to do both`});
  const at=new Date().toISOString(),updated=await updateVerification(ctx.techPack.id,ctx.techPack.version,v=>{
    for(const k of r.pendingCalloutKeys)v.acks[k]={by:`Future Basics for ${name}`,at};
    v.factorySign={name,at,by:`Future Basics (${req.auth.email||'staff'}) for ${name}: ${how}`};
  });
  if(!updated)return reply.code(409).send({error:'The tech pack changed: reload and try again'});
  recordDraftEdits(ctx.techPack.id,'countersigned').catch(()=>{});
  if(updated.locked_at)await flow(ctx.product.id,'pack-locked',{actorId:req.auth.sub,note:`v${ctx.techPack.version} countersigned for ${name} by Future Basics (${how})`});
  await pool.query(`insert into activities(client_id,product_id,actor_id,type,summary,metadata) values($1,$2,$3,'tech-pack',$4,$5)`,[ctx.product.client_id,ctx.product.id,req.auth.sub,`Tech pack v${ctx.techPack.version} countersigned for ${name} by Future Basics (${how})${updated.locked_at?' — locked for production':''}`,{techPackId:ctx.techPack.id,version:ctx.techPack.version,locked:Boolean(updated.locked_at),onBehalf:true}]).catch(()=>{});
  return {locked:Boolean(updated.locked_at),factorySign:normalizeVerification(updated.verification,updated.version).factorySign,techPack:techPackPayload(updated)};
});
// ---- An open invite for a pack: the code on a printed one-pager or a booth card. A factory that scans it says who it is and gets a quotation link of its own (client hidden, free).
const inviteView=(i,tp)=>i?{id:i.id,url:`${clientHubUrl}/i/${inviteCode(i.id)}`,expiresAt:i.expires_at,maxUses:i.max_uses,uses:i.uses,active:!i.revoked_at&&(!i.expires_at||new Date(i.expires_at)>new Date())&&i.uses<i.max_uses,revoked:Boolean(i.revoked_at),image:renderingUrl(tp.product_id)}:null;
async function activeInvite(tpId){return (await pool.query('select * from tech_pack_invites where tech_pack_id=$1 and revoked_at is null order by created_at desc limit 1',[tpId])).rows[0]||null}
app.get('/v1/admin/products/:id/tech-pack/invite',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  if(!UUID_RE.test(String(req.params.id)))return reply.code(404).send({error:'Product not found'});
  const tp=(await pool.query('select id,product_id from tech_packs where product_id=$1',[req.params.id])).rows[0];if(!tp)return reply.code(404).send({error:'Tech pack not found'});
  return {invite:inviteView(await activeInvite(tp.id),tp)};
});
app.post('/v1/admin/products/:id/tech-pack/invite',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const ctx=await loadAdminTechPack(req.params.id);if(!ctx?.techPack?.published_at)return reply.code(409).send({error:'Publish the tech pack first: a factory that scans the code reads the published version'});
  const tp=ctx.techPack,cur=await activeInvite(tp.id),days=Math.min(180,Math.max(1,Math.round(Number(req.body?.days)||30))),max=Math.min(200,Math.max(1,Math.round(Number(req.body?.max)||30)));
  if(cur&&req.body?.ensure===true&&(!cur.expires_at||new Date(cur.expires_at)>new Date())&&cur.uses<cur.max_uses)return {invite:inviteView(cur,tp)};
  if(cur)await pool.query('update tech_pack_invites set revoked_at=now() where id=$1',[cur.id]);
  const id=randomUUID(),row=(await pool.query(`insert into tech_pack_invites(id,tech_pack_id,code_hash,created_by,expires_at,max_uses) values($1,$2,$3,$4,now()+make_interval(days=>$5::int),$6) returning *`,[id,tp.id,hash(inviteCode(id)),req.auth.sub,days,max])).rows[0];
  await pool.query(`insert into activities(client_id,product_id,actor_id,type,summary) values($1,$2,$3,'tech-pack',$4)`,[ctx.product.client_id,ctx.product.id,req.auth.sub,`Open invite made for ${ctx.product.title} (${days} days, up to ${max} factories)`]).catch(()=>{});
  return reply.code(201).send({invite:inviteView(row,tp)});
});
app.delete('/v1/admin/products/:id/tech-pack/invite',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  if(!UUID_RE.test(String(req.params.id)))return reply.code(404).send({error:'Product not found'});
  const tp=(await pool.query('select id,product_id from tech_packs where product_id=$1',[req.params.id])).rows[0];if(!tp)return reply.code(404).send({error:'Tech pack not found'});
  const r=await pool.query('update tech_pack_invites set revoked_at=now() where tech_pack_id=$1 and revoked_at is null',[tp.id]);
  return {revoked:r.rowCount};
});
async function loadInvite(code){
  const inv=(await pool.query(`select i.*,tp.id tp_id,tp.product_id,tp.published_at,p.title,c.slug client_slug from tech_pack_invites i join tech_packs tp on tp.id=i.tech_pack_id join products p on p.id=tp.product_id join clients c on c.id=p.client_id where i.code_hash=$1`,[hash(String(code||''))])).rows[0];
  if(!inv||inviteCode(inv.id)!==String(code))return {error:{code:404,message:'This invitation is not valid'}};
  if(inv.revoked_at||!inv.published_at)return {error:{code:410,message:'This invitation has been withdrawn'}};
  if(inv.expires_at&&new Date(inv.expires_at)<new Date())return {error:{code:410,message:'This invitation has expired'}};
  if(inv.uses>=inv.max_uses)return {error:{code:410,message:'This invitation has reached the number of factories it was meant for'}};
  return {inv};
}
app.get('/v1/invite/:code',async(req,reply)=>{
  if(!throttle(`invite-view:${req.ip}`,{limit:120,windowMs:3600_000}))return reply.code(429).send({error:'Too many requests: try again in a while'});
  const {inv,error}=await loadInvite(req.params.code);if(error)return reply.code(error.code).send({error:error.message});
  const d=normalizeTechPack((await pool.query('select published_data from tech_packs where id=$1',[inv.tp_id])).rows[0]?.published_data);
  return {title:inv.title,category:d.style.category||'',image:renderingUrl(inv.product_id)};
});
app.post('/v1/invite/:code',async(req,reply)=>{
  if(!throttle(`invite-join:${req.ip}`,{limit:12,windowMs:3600_000}))return reply.code(429).send({error:'Too many sign-ups from here. Please try again in an hour.'});
  const b=req.body||{};if(String(b.website||'').trim())return reply.code(202).send({ok:true}); // honeypot
  const {inv,error}=await loadInvite(req.params.code);if(error)return reply.code(error.code).send({error:error.message});
  const f=(k,n)=>String(b[k]??'').replace(/\s+/g,' ').trim().slice(0,n)||null,company=f('company',120),email=(f('email',200)||'').toLowerCase()||null,wechat=f('wechat',80),phone=f('phone',60),contact=f('contact',120);
  if(!company)return reply.code(400).send({error:'Enter your company name'});
  if(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email))return reply.code(400).send({error:'Check the email address'});
  if(!email&&!wechat&&!phone)return reply.code(400).send({error:'Leave a way to reach you: email, WeChat or phone'});
  // the same email opening the invite again gets the same link back
  if(email){const again=(await pool.query('select id from tech_pack_shares where invite_id=$1 and lower(email)=$2 and revoked_at is null limit 1',[inv.id,email])).rows[0];if(again)return {url:`${clientHubUrl}/tp/${factoryShareToken(again.id)}`,again:true}}
  const sid=randomUUID(),label=company.slice(0,120);
  const share=(await pool.query(`insert into tech_pack_shares(id,tech_pack_id,token_hash,label,email,kind,invite_id,expires_at) values($1,$2,$3,$4,$5,'quote',$6,now()+interval '60 days') returning id`,[sid,inv.tp_id,hash(factoryShareToken(sid)),label,email,inv.id])).rows[0];
  await pool.query('update tech_pack_invites set uses=uses+1 where id=$1',[inv.id]);
  const who=[contact,email,wechat&&`WeChat ${wechat}`,phone].filter(Boolean).join(' · ');
  const prod=(await pool.query('select p.id,p.client_id,p.title from products p join tech_packs tp on tp.product_id=p.id where tp.id=$1',[inv.tp_id])).rows[0];
  await pool.query(`insert into activities(client_id,product_id,type,summary,metadata) values($1,$2,'tech-pack',$3,$4)`,[prod.client_id,prod.id,`${label} opened ${prod.title} from the invite (${who})`,{inviteId:inv.id,shareId:share.id}]).catch(()=>{});
  await pool.query(`insert into notifications(client_id,type,title,entity_type,entity_id) values($1,'factory-invite',$2,'product',$3)`,[prod.client_id,`${label} opened ${prod.title} from the invite: ${who}`,prod.id]).catch(()=>{});
  await notifyStaff(`Factory opened a pack from the invite: ${label}`,`<p><strong>${emailEscape(label)}</strong> scanned the invite for <strong>${emailEscape(prod.title)}</strong>.</p><p>${emailEscape(who)}</p>${hubButton(`${workHubUrl}/tech-packs/${prod.id}`,'Open the tech pack')}`).catch(()=>{});
  return reply.code(201).send({url:`${clientHubUrl}/tp/${factoryShareToken(share.id)}`});
});
// ---- Messages between Future Basics and a factory about one pack: one thread per factory link, never shown to the client ----
const cleanMsg=v=>String(v??'').replace(/\r/g,'').trim().slice(0,2000);
const msgRow=(m,label)=>({id:m.id,author_role:m.author_role,author_name:m.author_role==='admin'?'Future Basics':(m.author_name||label||'Factory'),body:m.callout_label?`About “${m.callout_label}”: ${m.body}`:m.body,rawBody:m.body,calloutKey:m.callout_key||null,calloutLabel:m.callout_label||null,resolved:Boolean(m.resolved_at),created_at:m.created_at});
// a callout key checked against the pack the factory is looking at: {key,label} or null when it names nothing in it
const calloutOf=(published,key)=>{const k=String(key||'').slice(0,60);if(!k)return null;const r=techPackReadiness(normalizeTechPack(published),emptyVerification(0)).callouts.find(c=>c.key===k);return r?{key:k,label:String(r.label||'').slice(0,80)}:null};
app.get('/v1/tp/:token/messages',async(req,reply)=>{
  const {row,error}=await loadShareByToken(req.params.token);if(error)return reply.code(error.code).send({error:error.message});
  const rows=(await pool.query('select * from factory_messages where share_id=$1 order by created_at',[row.share_id])).rows;
  await pool.query(`update factory_messages set factory_read_at=now() where share_id=$1 and author_role='admin' and factory_read_at is null`,[row.share_id]);
  return {messages:rows.map(m=>msgRow(m,row.share_label)),events:[]};
});
app.post('/v1/tp/:token/messages',async(req,reply)=>{
  if(!throttle(`fmsg:${req.params.token}`,{limit:30,windowMs:3600_000}))return reply.code(429).send({error:'Too many messages from this link. Please try again in an hour.'});
  const {row,error}=await loadShareByToken(req.params.token);if(error)return reply.code(error.code).send({error:error.message});
  const body=cleanMsg(req.body?.body);if(!body)return reply.code(400).send({error:'Write a message first'});
  const about=req.body?.key?calloutOf(row.published_data,req.body.key):null;if(req.body?.key&&!about)return reply.code(400).send({error:'Unknown callout'});
  const m=(await pool.query(`insert into factory_messages(share_id,tech_pack_id,author_role,author_name,body,factory_read_at,callout_key,callout_label) values($1,$2,'factory',$3,$4,now(),$5,$6) returning *`,[row.share_id,row.id,row.share_label,body,about?.key||null,about?.label||null])).rows[0];
  const summary=`${row.share_label} ${about?`asked about “${about.label}” on`:'wrote about'} ${row.title}: ${body.slice(0,140)}`;
  await pool.query(`insert into activities(client_id,product_id,type,summary,metadata) values($1,$2,'tech-pack',$3,$4)`,[row.client_id,row.product_id,summary,{techPackId:row.id,shareId:row.share_id,messageId:m.id}]).catch(()=>{});
  await pool.query(`insert into notifications(client_id,type,title,entity_type,entity_id) values($1,'factory-message',$2,'product',$3)`,[row.client_id,summary,row.product_id]).catch(()=>{});
  await notifyStaff(`Factory message: ${row.share_label} · ${row.title}`,`<p><strong>${emailEscape(row.share_label)}</strong> wrote about <strong>${emailEscape(row.title)}</strong>:</p><blockquote style="margin:8px 0;padding:8px 12px;border-left:3px solid #ccc">${emailEscape(body).replace(/\n/g,'<br>')}</blockquote>${hubButton(`${workHubUrl}/tech-packs/${row.product_id}`,'Open the tech pack and answer')}`).catch(()=>{});
  return reply.code(201).send({message:msgRow(m,row.share_label)});
});
// Staff: every factory link on a pack with how many unread messages it has, then the thread itself.
app.get('/v1/admin/products/:id/tech-pack/factory-threads',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  if(!UUID_RE.test(String(req.params.id)))return reply.code(404).send({error:'Product not found'});
  const tp=(await pool.query('select id from tech_packs where product_id=$1',[req.params.id])).rows[0];if(!tp)return {threads:[]};
  const rows=(await pool.query(`select s.id,s.label,s.kind,s.assigned,s.referral,s.revoked_at,
      (select count(*)::int from factory_messages m where m.share_id=s.id and m.author_role='factory' and m.staff_read_at is null) unread,
      (select count(*)::int from factory_messages m where m.share_id=s.id) total,(select max(created_at) from factory_messages m where m.share_id=s.id) last_at
    from tech_pack_shares s where s.tech_pack_id=$1 order by (s.revoked_at is not null), s.created_at desc`,[tp.id])).rows;
  return {threads:rows.map(r=>({shareId:r.id,label:r.label,kind:r.kind,active:!r.revoked_at,unread:r.unread,total:r.total,lastAt:r.last_at}))};
});
app.get('/v1/admin/tech-pack-shares/:id/messages',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const sh=await loadShareForStaff(req.params.id);if(!sh)return reply.code(404).send({error:'Link not found'});
  const rows=(await pool.query('select * from factory_messages where share_id=$1 order by created_at',[sh.share_id])).rows;
  await pool.query(`update factory_messages set staff_read_at=now() where share_id=$1 and author_role='factory' and staff_read_at is null`,[sh.share_id]);
  return {messages:rows.map(m=>msgRow(m,sh.share_label)),events:[]};
});
app.post('/v1/admin/tech-pack-shares/:id/messages',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const sh=await loadShareForStaff(req.params.id);if(!sh)return reply.code(404).send({error:'Link not found'});
  const body=cleanMsg(req.body?.body);if(!body)return reply.code(400).send({error:'Write a message first'});
  const pub=req.body?.key?(await pool.query('select published_data from tech_packs where id=$1',[sh.id])).rows[0]?.published_data:null,about=req.body?.key?calloutOf(pub,req.body.key):null;if(req.body?.key&&!about)return reply.code(400).send({error:'Unknown callout'});
  const m=(await pool.query(`insert into factory_messages(share_id,tech_pack_id,author_role,author_id,author_name,body,staff_read_at,callout_key,callout_label) values($1,$2,'admin',$3,'Future Basics',$4,now(),$5,$6) returning *`,[sh.share_id,sh.id,req.auth.sub,body,about?.key||null,about?.label||null])).rows[0];
  await pool.query(`update factory_messages set staff_read_at=now() where share_id=$1 and author_role='factory' and staff_read_at is null`,[sh.share_id]); // answering counts as having read what came before
  // tell the factory: by email when we have one for it, with a link when the link can be worked out again (assigned and referred packs)
  const info=(await pool.query(`select s.email,s.assigned,s.referral,s.supplier_id,su.contact_email,su.page_epoch from tech_pack_shares s left join suppliers su on su.id=s.supplier_id where s.id=$1`,[sh.share_id])).rows[0];
  const to=String(info?.email||info?.contact_email||'').trim().toLowerCase();let emailed=false;
  if(/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(to)){
    const link=(info.assigned||info.referral)?`${clientHubUrl}/tp/${factoryShareToken(sh.share_id)}`:null;
    try{emailed=await sendHubEmail({to,replyTo:req.auth.email||intakeNotificationEmail,subject:`Future Basics wrote to you about ${sh.title}`,html:hubEmailShell(`About ${sh.title}`,`<p>Hello ${emailEscape(sh.share_label)},</p><blockquote style="margin:8px 0;padding:8px 12px;border-left:3px solid #ccc">${emailEscape(body).replace(/\n/g,'<br>')}</blockquote>${link?hubButton(link,'Open the tech pack and reply'):'<p>Open your tech pack link and use the <strong>Messages</strong> tab to reply.</p>'}`)})}catch(e){app.log.warn({err:e.message,shareId:sh.share_id},'factory message email not sent')}
  }
  return reply.code(201).send({message:msgRow(m,sh.share_label),emailed:Boolean(emailed)});
});
// Staff: the questions factories asked about one callout each, still open or answered, across every link on the pack. A question is answered when staff replied about the
// same callout after it, or marked it resolved.
app.get('/v1/admin/products/:id/tech-pack/callout-questions',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  if(!UUID_RE.test(String(req.params.id)))return reply.code(404).send({error:'Product not found'});
  const tp=(await pool.query('select id from tech_packs where product_id=$1',[req.params.id])).rows[0];if(!tp)return {questions:[],open:0};
  const rows=(await pool.query(`select m.*,s.label share_label from factory_messages m join tech_pack_shares s on s.id=m.share_id where m.tech_pack_id=$1 and m.callout_key is not null order by m.created_at`,[tp.id])).rows;
  const out=rows.filter(m=>m.author_role==='factory').map(q=>{const replies=rows.filter(r=>r.author_role==='admin'&&r.share_id===q.share_id&&r.callout_key===q.callout_key&&new Date(r.created_at)>new Date(q.created_at));
    return {id:q.id,shareId:q.share_id,shareLabel:q.share_label,key:q.callout_key,label:q.callout_label,body:q.body,at:q.created_at,answered:Boolean(q.resolved_at)||replies.length>0,resolved:Boolean(q.resolved_at),replies:replies.map(r=>({body:r.body,at:r.created_at}))}});
  return {questions:out,open:out.filter(q=>!q.answered).length};
});
app.post('/v1/admin/tech-pack-messages/:id/resolve',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  if(!UUID_RE.test(String(req.params.id)))return reply.code(404).send({error:'Not found'});
  const r=(await pool.query(`update factory_messages set resolved_at=case when $2 then now() else null end,staff_read_at=coalesce(staff_read_at,now()) where id=$1 and author_role='factory' and callout_key is not null returning id,resolved_at`,[req.params.id,req.body?.resolved!==false])).rows[0];
  return r?{id:r.id,resolved:Boolean(r.resolved_at)}:reply.code(404).send({error:'Question not found'});
});
// Staff: the links sent for quotation, and what came back, side by side at one quantity.
app.get('/v1/admin/products/:id/tech-pack/quotes',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  if(!UUID_RE.test(String(req.params.id)))return reply.code(404).send({error:'Product not found'});
  const tp=(await pool.query('select id,version from tech_packs where product_id=$1',[req.params.id])).rows[0];if(!tp)return reply.code(404).send({error:'Tech pack not found'});
  const links=(await pool.query(`select s.*,q.id quote_id from tech_pack_shares s left join factory_quotes q on q.share_id=s.id where s.tech_pack_id=$1 and s.kind='quote' order by s.created_at desc`,[tp.id])).rows;
  const quotes=(await pool.query('select q.*,s.label share_label from factory_quotes q join tech_pack_shares s on s.id=q.share_id where q.tech_pack_id=$1 order by q.updated_at desc',[tp.id])).rows.map(q=>({...quoteRow(q),label:q.share_label}));
  const qty=Math.max(1,Math.round(Number(req.query?.qty))||defaultCompareQty(quotes));
  return {version:tp.version,qty,links:links.map(l=>({...shareRow(l),quoted:Boolean(l.quote_id)})),quotes,compare:compareQuotes(quotes,qty)};
});
app.post('/v1/tp/:token/sign',async(req,reply)=>{
  if(!factoryActionsOn())return reply.code(403).send({error:FACTORY_VIEW_ONLY});
  const {row,error}=await loadShareByToken(req.params.token);if(error)return reply.code(error.code).send({error:error.message});
  if(row.quote)return reply.code(403).send({error:'This link is for quotations only: send your quote from the Quote tab'});
  if(row.held)return reply.code(409).send({error:`A newer version is waiting for ${row.client_name}'s approval — countersign it once it is approved`});
  if(row.locked_at)return reply.code(409).send({error:'This tech pack is already signed and locked'});
  const name=String(req.body?.name||'').trim().slice(0,120);if(!name)return reply.code(400).send({error:'Type your full name to countersign'});
  const readiness=techPackReadiness(normalizeTechPack(row.published_data),normalizeVerification(row.verification,row.version));
  if(readiness.factorySign)return reply.code(409).send({error:`Version ${row.version} is already countersigned by ${readiness.factorySign.name}`});
  if(!readiness.brandSign)return reply.code(409).send({error:'Future Basics signs the tech pack before the factory countersigns'});
  if(readiness.pendingCalloutKeys.length)return reply.code(409).send({error:`Acknowledge every callout before countersigning (${readiness.pendingCalloutKeys.length} pending)`});
  const updated=await updateVerification(row.id,row.version,v=>{v.factorySign={name,at:new Date().toISOString(),by:row.share_label}});
  if(!updated)return reply.code(409).send({error:'A new version of this tech pack was published — reload to see it'});
  recordDraftEdits(row.id,'countersigned').catch(()=>{});
  if(updated.locked_at)await flow(row.product_id,'pack-locked',{note:`v${row.version} countersigned by ${row.share_label}`});
  await notifyStaff(`${row.share_label} countersigned ${row.title} v${row.version}`,`<p><strong>${emailEscape(row.share_label)}</strong> countersigned tech pack v${row.version} for <strong>${emailEscape(row.title)}</strong>${updated.locked_at?'. Every signature is in and the version is locked: the factory can start the sample.':'.'}</p>${hubButton(`${workHubUrl}/tech-packs/${row.product_id}`,'Open the tech pack')}`);
  await pool.query(`insert into activities(client_id,product_id,type,summary,metadata) values($1,$2,'tech-pack',$3,$4)`,
    [row.client_id,row.product_id,`Tech pack v${row.version} countersigned by ${row.share_label} (${name})${updated.locked_at?' — locked for production':''}`,{techPackId:row.id,version:row.version,locked:Boolean(updated.locked_at)}]);
  await pool.query(`insert into notifications(client_id,type,title,entity_type,entity_id) values($1,'tech-pack',$2,'product',$3)`,
    [row.client_id,`${row.share_label} countersigned tech pack v${row.version} for ${row.title}`,row.product_id]);
  return publishedTechPackView({...row,verification:updated.verification,locked_at:updated.locked_at},{audience:'factory',shareLabel:row.share_label});
});


// ---- Consignment / sell-to-us: public submissions with photos, then an offer → counter → accept negotiation ----
const consignNotificationEmail=process.env.CONSIGN_NOTIFICATION_EMAIL||intakeNotificationEmail;
const consignTicketUrl=(process.env.CONSIGN_TICKET_URL||'').replace(/\/$/,'');
const consignFromEmail=process.env.CONSIGN_FROM_EMAIL||process.env.AUTH_FROM_EMAIL||'Common Ground <hub@thefuturebasics.com>';
const imageExtensions=new Set(['.png','.jpg','.jpeg','.webp','.heic','.heif','.gif']);
const consignTicketLink=token=>consignTicketUrl?`${consignTicketUrl}?t=${encodeURIComponent(token)}`:null;
const consignImageUrl=req=>image=>`${req.protocol}://${req.headers.host}/v1/public/consignment-images/${image.id}`;
async function sendConsignEmail({to,subject,html,replyTo}){
  if(!process.env.RESEND_API_KEY){app.log.warn({to,subject},'RESEND_API_KEY missing; consignment email not sent');return false}
  const response=await trackedFetch('resend','https://api.resend.com/emails',{method:'POST',headers:{Authorization:`Bearer ${process.env.RESEND_API_KEY}`,'Content-Type':'application/json'},
    body:JSON.stringify({from:consignFromEmail,to:[to],reply_to:replyTo||undefined,subject,html})});
  if(!response.ok)throw new Error(`Consignment email delivery failed: ${response.status}`);return true;
}
const consignEmailShell=(title,body)=>`<div style="font-family:Arial,sans-serif;color:#141414;max-width:640px"><p style="font-size:12px;letter-spacing:.14em;text-transform:uppercase">Common Ground · Trade-in counter</p><h1 style="font-size:22px">${emailEscape(title)}</h1>${body}</div>`;
async function loadConsignment(where,value){
  const row=(await pool.query(`select * from consignments where ${where}=$1`,[value])).rows[0];if(!row)return null;
  const [images,offers]=await Promise.all([
    pool.query('select * from consignment_images where consignment_id=$1 order by created_at',[row.id]),
    pool.query('select * from consignment_offers where consignment_id=$1 order by created_at',[row.id])]);
  return {row,images:images.rows,offers:offers.rows};
}
async function applyConsignmentMove(row,offers,move){
  const next=nextOfferState(row,offers,move);
  const db=await pool.connect();
  try{
    await db.query('begin');
    if(next.closeOpen)await db.query('update consignment_offers set status=$2 where id=$1',[next.closeOpen.id,next.closeOpen.status]);
    await db.query('insert into consignment_offers(consignment_id,by,kind,amount_cents,note,status) values($1,$2,$3,$4,$5,$6)',[row.id,next.offer.by,next.offer.kind,next.offer.amount_cents,next.offer.note,next.offer.status]);
    await db.query('update consignments set status=$2,agreed_cents=$3,updated_at=now() where id=$1',[row.id,next.patch.status,next.patch.agreed_cents]);
    await db.query('commit');
  }catch(error){await db.query('rollback').catch(()=>{});throw error}finally{db.release()}
  return next;
}
async function notifyConsignmentMove(row,next,move){
  const link=consignTicketLink(row.token),amount=next.offer.amount_cents?formatCents(next.offer.amount_cents):'';
  try{
    if(move.by==='store'){
      const verb={offer:`made you an offer of ${amount}`,counter:`countered at ${amount}`,accept:`accepted your counter of ${amount}`,decline:'passed on this one'}[move.action];
      await sendConsignEmail({to:row.seller_email,subject:`${row.item_title} — Common Ground ${move.action==='offer'?'offer':move.action==='counter'?'counter-offer':move.action==='accept'?'deal':'update'}`,
        html:consignEmailShell(row.item_title,`<p>Common Ground ${emailEscape(verb)}.${next.offer.note?' <em>'+emailEscape(next.offer.note)+'</em>':''}</p>${move.action==='accept'?'<p>We\'ll follow up with drop-off or shipping details.</p>':''}${link?`<p><a href="${link}" style="display:inline-block;background:#E0322B;color:#fff;padding:12px 18px;text-decoration:none;font-weight:700">Open your trade-in ticket</a></p>`:''}`)});
    }else{
      const verb={counter:`countered at ${amount}`,accept:`accepted your offer of ${amount}`,decline:'declined your offer'}[move.action];
      await sendConsignEmail({to:consignNotificationEmail,replyTo:row.seller_email,subject:`Trade-in: ${row.seller_name} ${move.action==='accept'?'accepted':move.action==='counter'?'countered':'declined'} — ${row.item_title}`,
        html:consignEmailShell(row.item_title,`<p><strong>${emailEscape(row.seller_name)}</strong> ${emailEscape(verb)}.${next.offer.note?' <em>'+emailEscape(next.offer.note)+'</em>':''}</p><p><a href="${workHubUrl}/consign/${row.id}">Open in Work</a></p>`)});
    }
  }catch(error){app.log.error({error,consignmentId:row.id},'Consignment notification email failed')}
}
async function storeConsignmentImage(consignmentId,part){
  const originalName=cleanName(part.filename||'photo.jpg');if(!imageExtensions.has(extname(originalName).toLowerCase()))throw Object.assign(new Error('Photos must be JPG, PNG, WEBP or HEIC'),{statusCode:415});
  const storageName=`${randomBytes(18).toString('hex')}-${originalName}`,path=join(uploadDir,storageName);
  try{
    await pipeline(part.file,createWriteStream(path,{flags:'wx'}));
    return (await pool.query('insert into consignment_images(consignment_id,original_name,storage_name,mime_type,size_bytes) values($1,$2,$3,$4,$5) returning *',[consignmentId,originalName,storageName,part.mimetype,part.file.bytesRead])).rows[0];
  }catch(error){await unlink(path).catch(()=>{});throw error}
}

app.post('/v1/public/consignments',async(req,reply)=>{
  if(!publicIntakeAllowed(req.ip))return reply.code(429).send({error:'Too many submissions. Please try again in an hour.'});
  const fields={},images=[];let row=null,spam=false;
  const create=async()=>{
    if(row||spam)return row;
    spam=Boolean(String(fields.company_fax||'').trim());if(spam)return null;
    const data=normalizeSubmission(fields),token=randomBytes(24).toString('base64url');
    row=(await pool.query(`insert into consignments(token,seller_name,seller_email,seller_phone,item_title,brand,size,condition,deal_type,asking_cents,details)
      values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning *`,[token,data.seller_name,data.seller_email,data.seller_phone,data.item_title,data.brand,data.size,data.condition,data.deal_type,data.asking_cents,data.details])).rows[0];
    return row;
  };
  for await(const part of req.parts()){
    if(part.type==='file'){
      await create();
      if(spam||images.length>=5){for await(const _chunk of part.file){};continue}
      images.push(await storeConsignmentImage(row.id,part));
    }else fields[part.fieldname]=part.value;
  }
  await create();
  if(spam)return reply.code(202).send({ok:true});
  const link=consignTicketLink(row.token),imgUrl=consignImageUrl(req);
  try{
    await sendConsignEmail({to:consignNotificationEmail,replyTo:row.seller_email,subject:`New trade-in: ${row.item_title}${row.asking_cents?' · asking '+formatCents(row.asking_cents):''}`,
      html:consignEmailShell(row.item_title,`<p><strong>${emailEscape(row.seller_name)}</strong> · ${emailEscape(row.seller_email)}${row.seller_phone?' · '+emailEscape(row.seller_phone):''}</p><p>${emailEscape([row.brand,row.size?'Size '+row.size:null,row.condition,row.deal_type].filter(Boolean).join(' · '))}</p>${row.details?'<p>'+emailEscape(row.details).replace(/\n/g,'<br>')+'</p>':''}<p>${images.map(i=>`<a href="${imgUrl(i)}"><img src="${imgUrl(i)}" width="120" style="margin:4px;border:2px solid #141414"></a>`).join('')}</p><p><a href="${workHubUrl}/consign/${row.id}">Review and make an offer in Work</a></p>`)});
    await sendConsignEmail({to:row.seller_email,subject:`We got it — ${row.item_title}`,
      html:consignEmailShell('Ticket received',`<p>Thanks ${emailEscape(row.seller_name)}. We'll look over <strong>${emailEscape(row.item_title)}</strong> and send an offer, usually within 48 hours.</p>${link?`<p><a href="${link}" style="display:inline-block;background:#E0322B;color:#fff;padding:12px 18px;text-decoration:none;font-weight:700">Track your trade-in ticket</a></p><p style="color:#666;font-size:12px">Keep this link: it's how you'll see and answer offers.</p>`:''}`)});
  }catch(error){app.log.error({error,consignmentId:row.id},'Consignment saved but notification email failed')}
  return reply.code(201).send({ok:true,id:row.id,token:row.token,ticket_url:link,images:images.length});
});

app.get('/v1/public/consignments/:token',async(req,reply)=>{
  const loaded=await loadConsignment('token',String(req.params.token||'').slice(0,64));
  if(!loaded)return reply.code(404).send({error:'Ticket not found'});
  return {consignment:consignmentView(loaded.row,loaded.images,loaded.offers,consignImageUrl(req))};
});

app.post('/v1/public/consignments/:token/respond',async(req,reply)=>{
  const loaded=await loadConsignment('token',String(req.params.token||'').slice(0,64));
  if(!loaded)return reply.code(404).send({error:'Ticket not found'});
  const body=req.body||{},move={by:'seller',action:String(body.action||''),amountCents:body.amount_cents,note:body.note};
  if(!['counter','accept','decline'].includes(move.action))return reply.code(400).send({error:'Action must be counter, accept or decline.'});
  const next=await applyConsignmentMove(loaded.row,loaded.offers,move);
  await notifyConsignmentMove(loaded.row,next,move);
  const fresh=await loadConsignment('id',loaded.row.id);
  return {ok:true,consignment:consignmentView(fresh.row,fresh.images,fresh.offers,consignImageUrl(req))};
});

app.get('/v1/public/consignment-images/:id',async(req,reply)=>{
  const image=(await pool.query('select * from consignment_images where id=$1',[String(req.params.id||'').slice(0,64)])).rows[0];
  if(!image)return reply.code(404).send({error:'Not found'});
  return reply.header('cache-control','private, max-age=86400').type(image.mime_type||'application/octet-stream').send(createReadStream(join(uploadDir,image.storage_name))); // the seller's own pictures: the browser may keep them, the CDN may not
});

app.get('/v1/admin/consignments',{preHandler:[authenticate,adminOnly]},async req=>{
  const status=String(req.query.status||'open');
  const where=status==='open'?`status in ('submitted','reviewing','offered','countered')`:status==='all'?'true':'status=$1';
  const params=status==='open'||status==='all'?[]:[status];
  const rows=(await pool.query(`select c.*,(select storage_name from consignment_images i where i.consignment_id=c.id order by created_at limit 1) cover,
    (select id from consignment_images i where i.consignment_id=c.id order by created_at limit 1) cover_id,
    (select count(*) from consignment_offers o where o.consignment_id=c.id) offer_count,
    (select amount_cents from consignment_offers o where o.consignment_id=c.id and o.status='open' order by created_at desc limit 1) open_amount_cents,
    (select by from consignment_offers o where o.consignment_id=c.id and o.status='open' order by created_at desc limit 1) open_by
    from consignments c where ${where} order by c.updated_at desc limit 200`,params)).rows;
  const counts=(await pool.query('select status,count(*)::int n from consignments group by status')).rows;
  const imgUrl=consignImageUrl(req);
  return {consignments:rows.map(r=>({id:r.id,item_title:r.item_title,brand:r.brand,size:r.size,condition:r.condition,deal_type:r.deal_type,asking_cents:r.asking_cents,status:r.status,agreed_cents:r.agreed_cents,
    seller_name:r.seller_name,seller_email:r.seller_email,created_at:r.created_at,updated_at:r.updated_at,offer_count:Number(r.offer_count),open_amount_cents:r.open_amount_cents,open_by:r.open_by,
    cover_url:r.cover_id?imgUrl({id:r.cover_id}):null,waiting_on:r.status==='countered'||r.status==='submitted'||r.status==='reviewing'?'store':r.status==='offered'?'seller':null})),counts};
});
app.get('/v1/admin/consignments/:id',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const loaded=await loadConsignment('id',String(req.params.id||'').slice(0,64));
  if(!loaded)return reply.code(404).send({error:'Not found'});
  return {consignment:consignmentView(loaded.row,loaded.images,loaded.offers,consignImageUrl(req),{audience:'staff'}),ticket_url:consignTicketLink(loaded.row.token)};
});
app.post('/v1/admin/consignments/:id/offers',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const loaded=await loadConsignment('id',String(req.params.id||'').slice(0,64));
  if(!loaded)return reply.code(404).send({error:'Not found'});
  const body=req.body||{},move={by:'store',action:String(body.action||''),amountCents:body.amount_cents,note:body.note};
  if(!['offer','counter','accept','decline'].includes(move.action))return reply.code(400).send({error:'Action must be offer, counter, accept or decline.'});
  const next=await applyConsignmentMove(loaded.row,loaded.offers,move);
  await notifyConsignmentMove(loaded.row,next,move);
  const fresh=await loadConsignment('id',loaded.row.id);
  return {ok:true,consignment:consignmentView(fresh.row,fresh.images,fresh.offers,consignImageUrl(req),{audience:'staff'})};
});
app.patch('/v1/admin/consignments/:id',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const body=req.body||{},id=String(req.params.id||'').slice(0,64);
  const row=(await pool.query('select * from consignments where id=$1',[id])).rows[0];if(!row)return reply.code(404).send({error:'Not found'});
  const status=body.status?String(body.status):row.status;
  const allowed={submitted:['reviewing','withdrawn'],reviewing:['submitted','withdrawn'],offered:['withdrawn'],countered:['withdrawn'],accepted:['paid','withdrawn'],paid:[],declined:['submitted'],withdrawn:['submitted']};
  if(status!==row.status&&!(allowed[row.status]||[]).includes(status))return reply.code(409).send({error:`Can't move a ${row.status} ticket to ${status}`});
  const notes=body.staff_notes!==undefined?String(body.staff_notes).slice(0,4000):row.staff_notes;
  const updated=(await pool.query('update consignments set status=$2,staff_notes=$3,updated_at=now() where id=$1 returning *',[id,status,notes])).rows[0];
  const fresh=await loadConsignment('id',id);
  return {ok:true,consignment:consignmentView(updated,fresh.images,fresh.offers,consignImageUrl(req),{audience:'staff'})};
});

// ---- Make an offer: buyer opens with a paid checkout (card capture), store has 24h to accept/counter/decline ----
const offerNotificationEmail=process.env.OFFER_NOTIFICATION_EMAIL||consignNotificationEmail;
const offerTicketUrl=(process.env.OFFER_TICKET_URL||'').replace(/\/$/,'');
const offerFromEmail=process.env.OFFER_FROM_EMAIL||consignFromEmail;
const offerTicketLink=token=>offerTicketUrl?`${offerTicketUrl}?t=${encodeURIComponent(token)}`:null;
async function sendOfferEmail({to,subject,html,replyTo}){
  if(!process.env.RESEND_API_KEY){app.log.warn({to,subject},'RESEND_API_KEY missing; offer email not sent');return false}
  const response=await trackedFetch('resend','https://api.resend.com/emails',{method:'POST',headers:{Authorization:`Bearer ${process.env.RESEND_API_KEY}`,'Content-Type':'application/json'},
    body:JSON.stringify({from:offerFromEmail,to:[to],reply_to:replyTo||undefined,subject,html})});
  if(!response.ok)throw new Error(`Offer email delivery failed: ${response.status}`);return true;
}
const offerEmailShell=(title,body)=>`<div style="font-family:Arial,sans-serif;color:#141414;max-width:640px"><p style="font-size:12px;letter-spacing:.14em;text-transform:uppercase">Common Ground · Make an offer</p><h1 style="font-size:22px">${emailEscape(title)}</h1>${body}</div>`;

const asMoney=cents=>(cents/100).toFixed(2);
const toVariantGid=id=>/^gid:\/\//.test(String(id))?String(id):`gid://shopify/ProductVariant/${String(id).replace(/\D/g,'')}`;

async function fetchOfferContext(variantGid){
  const data=await shopifyGraphql(OFFER_CONTEXT_QUERY,{variantId:variantGid});
  const variant=data?.productVariant;
  if(!variant)throw Object.assign(new Error('That item could not be found.'),{statusCode:404});
  if(variant.product?.status!=='ACTIVE'||!variant.availableForSale)throw Object.assign(new Error('That item is not currently available for offers.'),{statusCode:409});
  if(String(variant.product?.accepts?.value).toLowerCase()!=='true')throw Object.assign(new Error('This item does not accept offers.'),{statusCode:409});
  const minPercent=Number(variant.product?.minPercent?.value)||50;
  return {
    productId:variant.product.id, productTitle:variant.product.title, variantTitle:variant.title,
    imageUrl:variant.image?.url||null, listPriceCents:Math.round(Number(variant.price)*100), minPercent
  };
}
async function createOfferDraftOrder({variantGid,quantity,amountCents,buyer,offerId,note}){
  const data=await shopifyGraphql(DRAFT_ORDER_CREATE,{input:{
    lineItems:[{variantId:variantGid,quantity,priceOverride:{amount:asMoney(amountCents),currencyCode:'USD'}}],
    email:buyer.email,phone:buyer.phone||undefined,tags:['make-an-offer'],note:note||`Make an Offer — ${offerId}`
  }});
  const payload=requireNoUserErrors(data.draftOrderCreate);
  return payload.draftOrder;
}
async function pollDraftOrderPaid(draftOrderId){
  const data=await shopifyGraphql(DRAFT_ORDER_STATUS,{id:draftOrderId});
  return data?.draftOrder?.order||null;
}
async function captureOfferOrder(orderGid,amountCents){
  const data=await shopifyGraphql(ORDER_TRANSACTIONS_QUERY,{id:orderGid});
  const transactions=data?.order?.transactions||[];
  if(transactions.some(t=>['SALE','CAPTURE'].includes(t.kind)&&t.status==='SUCCESS'))return;
  const auth=transactions.find(t=>t.kind==='AUTHORIZATION'&&t.status==='SUCCESS');
  if(!auth)throw Object.assign(new Error('No authorized payment found to capture on this order.'),{statusCode:409});
  const currency=auth.amountSet?.shopMoney?.currencyCode||'USD';
  const captured=await shopifyGraphql(ORDER_CAPTURE,{input:{id:orderGid,parentTransactionId:auth.id,amount:asMoney(amountCents),currency}});
  requireNoUserErrors(captured.orderCapture);
}
async function releaseOfferOrder(orderGid,{reason='CUSTOMER',staffNote}={}){
  const cancelled=await shopifyGraphql(ORDER_CANCEL,{orderId:orderGid,refund:true,reason,staffNote:staffNote||'Make an Offer — released'});
  requireNoOrderCancelErrors(cancelled.orderCancel);
}

async function loadOffer(where,value){
  const row=(await pool.query(`select * from product_offers where ${where}=$1`,[value])).rows[0];if(!row)return null;
  const moves=(await pool.query('select * from product_offer_moves where offer_id=$1 order by created_at',[row.id])).rows;
  return {row,moves};
}
async function applyOfferMove(row,move){
  const next=nextOfferMove(row,move);
  const db=await pool.connect();
  let updated;
  try{
    await db.query('begin');
    await db.query('insert into product_offer_moves(offer_id,by,kind,amount_cents,note) values($1,$2,$3,$4,$5)',[row.id,next.move.by,next.move.kind,next.move.amount_cents,next.move.note]);
    const patch={...next.patch};
    updated=(await db.query(
      `update product_offers set
         status=coalesce($2,status), current_amount_cents=coalesce($3,current_amount_cents), agreed_cents=coalesce($4,agreed_cents),
         respond_by=coalesce($5,respond_by), payment_due_by=coalesce($6,payment_due_by),
         awaiting_counter_payment=coalesce($7,awaiting_counter_payment), updated_at=now()
       where id=$1 returning *`,
      [row.id,patch.status??null,patch.current_amount_cents??null,patch.agreed_cents??null,patch.respond_by??null,patch.payment_due_by??null,
       patch.awaiting_counter_payment===undefined?null:patch.awaiting_counter_payment])).rows[0];
    await db.query('commit');
  }catch(error){await db.query('rollback').catch(()=>{});throw error}finally{db.release()}

  let checkoutUrl=null,settlementError=null;
  try{
    if(next.settlement==='capture'){
      await captureOfferOrder(updated.shopify_order_id,updated.agreed_cents??updated.current_amount_cents);
    }else if(next.settlement==='release_hold'){
      if(updated.shopify_order_id)await releaseOfferOrder(updated.shopify_order_id,{reason:move.by==='store'?'STAFF':'CUSTOMER'});
    }else if(next.settlement==='create_counter_checkout'){
      const draft=await createOfferDraftOrder({variantGid:toVariantGid(updated.shopify_variant_id),quantity:updated.quantity,amountCents:updated.current_amount_cents,
        buyer:{email:updated.buyer_email,phone:updated.buyer_phone},offerId:updated.id,note:`Make an Offer (counter accepted) — ${updated.id}`});
      updated=(await pool.query('update product_offers set shopify_draft_order_id=$2,shopify_draft_order_invoice_url=$3,shopify_order_id=null,shopify_order_name=null,updated_at=now() where id=$1 returning *',
        [updated.id,draft.id,draft.invoiceUrl])).rows[0];
      checkoutUrl=draft.invoiceUrl;
    }
  }catch(error){
    settlementError=error;
    app.log.error({error,offerId:updated.id,settlement:next.settlement},'Offer settlement with Shopify failed');
    await pool.query('update product_offers set staff_notes=coalesce(staff_notes,\'\')||$2,updated_at=now() where id=$1',
      [updated.id,`\n[${new Date().toISOString()}] Shopify ${next.settlement} failed: ${error.message}`]);
  }
  return {row:updated,move:next.move,settlementError,checkoutUrl};
}
async function notifyOfferMove({row,move,checkoutUrl}){
  const link=offerTicketLink(row.token),amount=move.amount_cents?formatCents(move.amount_cents):'';
  try{
    if(move.by==='store'){
      const verb={counter:`countered your offer at ${amount}`,accept:`accepted your offer of ${amount}`,decline:'passed on your offer'}[move.kind];
      if(!verb)return;
      await sendOfferEmail({to:row.buyer_email,subject:`${row.product_title} — ${move.kind==='counter'?'counter-offer':move.kind==='accept'?'offer accepted':'update on your offer'}`,
        html:offerEmailShell(row.product_title,`<p>Common Ground ${emailEscape(verb)}.${move.note?' <em>'+emailEscape(move.note)+'</em>':''}</p>${move.kind==='counter'&&link?`<p><a href="${link}" style="display:inline-block;background:#E0322B;color:#fff;padding:12px 18px;text-decoration:none;font-weight:700">Review the counter-offer</a></p>`:''}${move.kind==='accept'?'<p>Your order is confirmed — we\'ll email tracking once it ships.</p>':''}`)});
    }else if(move.by==='buyer'&&['accept','decline'].includes(move.kind)){
      const verb={accept:`accepted the counter-offer of ${amount}`,decline:'declined the counter-offer'}[move.kind];
      await sendOfferEmail({to:offerNotificationEmail,replyTo:row.buyer_email,subject:`Offer: ${row.buyer_name} ${move.kind==='accept'?'accepted':'declined'} — ${row.product_title}`,
        html:offerEmailShell(row.product_title,`<p><strong>${emailEscape(row.buyer_name)}</strong> ${emailEscape(verb)}.</p><p><a href="${workHubUrl}/offers/${row.id}">Open in Work</a></p>`)});
      if(move.kind==='accept'&&checkoutUrl)await sendOfferEmail({to:row.buyer_email,subject:`Pay to confirm — ${row.product_title}`,
        html:offerEmailShell(row.product_title,`<p>One step left: complete checkout at your agreed price of ${amount} to confirm the order.</p><p><a href="${checkoutUrl}" style="display:inline-block;background:#E0322B;color:#fff;padding:12px 18px;text-decoration:none;font-weight:700">Pay ${amount}</a></p>`)});
    }else if(move.by==='system'&&move.kind==='expire'){
      await sendOfferEmail({to:row.buyer_email,subject:`Offer expired — ${row.product_title}`,
        html:offerEmailShell(row.product_title,`<p>The 24-hour response window closed, so this offer has expired.${row.status==='expired'?' Any card hold has been released.':''}</p>`)});
      await sendOfferEmail({to:offerNotificationEmail,subject:`Offer expired (missed 24h window) — ${row.product_title}`,
        html:offerEmailShell(row.product_title,`<p><strong>${emailEscape(row.buyer_name)}</strong>'s offer on <strong>${emailEscape(row.product_title)}</strong> expired unanswered.</p><p><a href="${workHubUrl}/offers/${row.id}">Open in Work</a></p>`)});
    }
  }catch(error){app.log.error({error,offerId:row.id},'Offer notification email failed')}
}

app.post('/v1/public/offers',async(req,reply)=>{
  if(!publicIntakeAllowed(req.ip))return reply.code(429).send({error:'Too many submissions. Please try again in an hour.'});
  const body=req.body||{};
  if(String(body.company_fax||'').trim())return reply.code(202).send({ok:true});
  const buyer=normalizeOfferSubmission(body);
  const variantGid=toVariantGid(body.variant_id);
  const context=await fetchOfferContext(variantGid);
  const quantity=buyer.quantity;
  const amountCents=normalizeOfferAmount(body.amount_cents??Math.round(Number(body.amount)*100),{listPriceCents:context.listPriceCents,minPercent:context.minPercent});
  const token=randomBytes(24).toString('base64url');
  const draft=await createOfferDraftOrder({variantGid,quantity,amountCents,buyer,offerId:token});
  const row=(await pool.query(
    `insert into product_offers(token,shopify_product_id,shopify_variant_id,product_title,variant_title,image_url,buyer_name,buyer_email,buyer_phone,
       quantity,list_price_cents,current_amount_cents,shopify_draft_order_id,shopify_draft_order_invoice_url,payment_due_by)
     values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) returning *`,
    [token,context.productId,String(body.variant_id),context.productTitle,context.variantTitle,context.imageUrl,buyer.buyer_name,buyer.buyer_email,buyer.buyer_phone,
     quantity,context.listPriceCents,amountCents,draft.id,draft.invoiceUrl,new Date(Date.now()+2*3600*1000)])).rows[0];
  await pool.query('insert into product_offer_moves(offer_id,by,kind,amount_cents,note) values($1,$2,$3,$4,$5)',[row.id,'buyer','offer',amountCents,buyer.note]);
  const link=offerTicketLink(row.token);
  try{
    await sendOfferEmail({to:offerNotificationEmail,replyTo:row.buyer_email,subject:`New offer: ${formatCents(amountCents)} on ${row.product_title}`,
      html:offerEmailShell(row.product_title,`<p><strong>${emailEscape(row.buyer_name)}</strong> · ${emailEscape(row.buyer_email)}${row.buyer_phone?' · '+emailEscape(row.buyer_phone):''}</p><p>Offered ${formatCents(amountCents)} on ${emailEscape(row.product_title)}${row.variant_title?' ('+emailEscape(row.variant_title)+')':''}, list ${formatCents(row.list_price_cents)}.</p><p>Card capture is pending checkout — you'll get a 24-hour clock once it clears.</p><p><a href="${workHubUrl}/offers/${row.id}">Open in Work</a></p>`)});
    await sendOfferEmail({to:row.buyer_email,subject:`Complete your offer — ${row.product_title}`,
      html:offerEmailShell(row.product_title,`<p>Thanks ${emailEscape(row.buyer_name)}. One step left: complete checkout for your offer of ${formatCents(amountCents)} to place it. We'll respond within 24 hours — if we decline or don't respond in time, it's automatically refunded (or the hold released, depending on your card).</p><p><a href="${draft.invoiceUrl}" style="display:inline-block;background:#E0322B;color:#fff;padding:12px 18px;text-decoration:none;font-weight:700">Complete checkout</a></p>${link?`<p style="color:#666;font-size:12px">Track this offer: <a href="${link}">${link}</a></p>`:''}`)});
  }catch(error){app.log.error({error,offerId:row.id},'Offer saved but notification email failed')}
  return reply.code(201).send({ok:true,token:row.token,ticket_url:link,checkout_url:draft.invoiceUrl,offer:offerView(row,[])});
});

app.get('/v1/public/offers/:token',async(req,reply)=>{
  const loaded=await loadOffer('token',String(req.params.token||'').slice(0,64));
  if(!loaded)return reply.code(404).send({error:'Offer not found'});
  return {offer:offerView(loaded.row,loaded.moves)};
});

app.post('/v1/public/offers/:token/respond',async(req,reply)=>{
  const loaded=await loadOffer('token',String(req.params.token||'').slice(0,64));
  if(!loaded)return reply.code(404).send({error:'Offer not found'});
  const body=req.body||{},action=String(body.action||'');
  if(!['accept','decline'].includes(action))return reply.code(400).send({error:'Action must be accept or decline.'});
  const result=await applyOfferMove(loaded.row,{by:'buyer',action,note:body.note});
  await notifyOfferMove(result);
  const fresh=await loadOffer('id',result.row.id);
  return {ok:true,checkout_url:result.checkoutUrl,offer:offerView(fresh.row,fresh.moves)};
});

app.get('/v1/admin/offers',{preHandler:[authenticate,adminOnly]},async req=>{
  const status=String(req.query.status||'open');
  const where=status==='open'?`status in ('awaiting_payment','pending_review','countered')`:status==='all'?'true':'status=$1';
  const params=status==='open'||status==='all'?[]:[status];
  const rows=(await pool.query(`select * from product_offers where ${where} order by updated_at desc limit 200`,params)).rows;
  const counts=(await pool.query('select status,count(*)::int n from product_offers group by status')).rows;
  return {offers:rows.map(r=>({...offerView(r,[],{audience:'staff'}),
    waiting_on:r.status==='pending_review'?'store':r.status==='countered'||r.status==='awaiting_payment'?'buyer':null})),counts};
});
app.get('/v1/admin/offers/:id',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const loaded=await loadOffer('id',String(req.params.id||'').slice(0,64));
  if(!loaded)return reply.code(404).send({error:'Not found'});
  return {offer:offerView(loaded.row,loaded.moves,{audience:'staff'}),ticket_url:offerTicketLink(loaded.row.token)};
});
app.post('/v1/admin/offers/:id/respond',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const loaded=await loadOffer('id',String(req.params.id||'').slice(0,64));
  if(!loaded)return reply.code(404).send({error:'Not found'});
  const body=req.body||{},action=String(body.action||'');
  if(!['counter','accept','decline'].includes(action))return reply.code(400).send({error:'Action must be counter, accept or decline.'});
  const result=await applyOfferMove(loaded.row,{by:'store',action,amountCents:body.amount_cents,note:body.note,bounds:{listPriceCents:loaded.row.list_price_cents}});
  await notifyOfferMove(result);
  const fresh=await loadOffer('id',result.row.id);
  return {ok:true,warning:result.settlementError?result.settlementError.message:undefined,offer:offerView(fresh.row,fresh.moves,{audience:'staff'})};
});
app.patch('/v1/admin/offers/:id',{preHandler:[authenticate,adminOnly]},async(req,reply)=>{
  const id=String(req.params.id||'').slice(0,64),body=req.body||{};
  const row=(await pool.query('update product_offers set staff_notes=$2,updated_at=now() where id=$1 returning *',[id,body.staff_notes!==undefined?String(body.staff_notes).slice(0,4000):null])).rows[0];
  if(!row)return reply.code(404).send({error:'Not found'});
  const fresh=await loadOffer('id',id);
  return {ok:true,offer:offerView(fresh.row,fresh.moves,{audience:'staff'})};
});

async function runOfferSweep(){
  const pending=(await pool.query(`select * from product_offers where status='awaiting_payment' and shopify_draft_order_id is not null`)).rows;
  for(const row of pending){
    try{
      const order=await pollDraftOrderPaid(row.shopify_draft_order_id);
      if(order){
        const withOrder=(await pool.query('update product_offers set shopify_order_id=$2,shopify_order_name=$3,updated_at=now() where id=$1 returning *',[row.id,order.id,order.name])).rows[0];
        const result=await applyOfferMove(withOrder,{by:'system',action:'paid'});
        await notifyOfferMove(result);
      }else if(row.payment_due_by&&new Date(row.payment_due_by)<new Date()){
        const result=await applyOfferMove(row,{by:'system',action:'cancel'});
        await notifyOfferMove(result);
      }
    }catch(error){app.log.error({error,offerId:row.id},'Offer payment-poll sweep failed for this offer')}
  }
  const overdue=(await pool.query(`select * from product_offers where status in ('pending_review','countered') and respond_by<now()`)).rows;
  for(const row of overdue){
    try{
      const result=await applyOfferMove(row,{by:'system',action:'expire'});
      await notifyOfferMove(result);
    }catch(error){app.log.error({error,offerId:row.id},'Offer expiry sweep failed for this offer')}
  }
}

// A page that broke in someone's browser says so here (src/feedback.js sends it), so it shows in the failure log on the platform health page
// beside the server's own failures. Open to anyone, so it is small, counted per address, and never carries a token: a long path segment
// (an id, a share token) is written as ":id", and the query is dropped.
app.post('/v1/public/client-errors', { bodyLimit: 4000 }, async (req, reply) => {
  if (!publicIntakeAllowed(req.ip, { bucket: 'client-errors', limit: 30 })) return reply.code(204).send();
  const b = req.body && typeof req.body === 'object' ? req.body : {}, msg = String(b.message || '').replace(/\s+/g, ' ').trim().slice(0, 300);
  const page = String(b.page || '').split(/[?#]/)[0].split('/').map(seg => (seg.length >= 16 || /^[0-9a-f-]{8,}$/i.test(seg) ? ':id' : seg)).join('/').slice(0, 120);
  if (msg) reportError('browser', `${page || '(page)'}: ${msg}`, { page, where: String(b.where || '').slice(0, 160), agent: String(req.headers['user-agent'] || '').slice(0, 160) });
  return reply.code(204).send();
});
app.setErrorHandler((error, req, reply) => {
  // Postgres class 22 = the value could not be read as the column's type (a malformed uuid in the path, a NUL byte in text)
  if (/^22/.test(String(error.code || '')) && !error.statusCode) {
    const inPath = Object.keys(req.params || {}).length > 0;
    req.log.warn({ err: error.message, code: error.code }, 'malformed input');
    return reply.code(inPath ? 404 : 400).send({ error: inPath ? 'Not found' : 'Some of that input could not be read' });
  }
  req.log.error(error);
  if (!error.statusCode || error.statusCode >= 500) reportError('web', `${req.method} ${req.routeOptions?.url || req.url.split('?')[0]}: ${error.message}`, { status: error.statusCode || 500 });
  // a failure nobody planned for is said in words a person can act on; what went wrong is in the log and the failure log, not on their screen
  reply.code(error.statusCode || 500).send({ error: error.statusCode ? error.message : 'Something went wrong on our side. Nothing is lost: try again in a moment.' });
});

// A promise nobody caught (work started and not awaited, whose failure was not handled) used to end the process: Node's default. That drops
// every request in flight for everyone, and after five such crashes in a row Railway stops restarting the service. It is logged and kept in
// the failure log instead, and the service carries on. An uncaught exception still ends the process: after one its state cannot be trusted,
// and Railway starts a fresh one.
process.on('unhandledRejection', reason => {
  const err = reason instanceof Error ? reason : new Error(String(reason));
  try { app.log.error({ err }, 'unhandled rejection'); } catch {}
  reportError('server', `Unhandled rejection: ${String(err.message).slice(0, 300)}`, { stack: String(err.stack || '').split('\n').slice(1, 5).map(l => l.trim()).join(' | ') });
});

// Graceful shutdown: Railway sends SIGTERM on every redeploy. Without a handler
// Node exits non-zero (143), which Railway reports as a crash. Close cleanly and
// exit 0 so routine redeploys stop firing crash-alert emails.
let shuttingDown = false;
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    try { await app.close(); } catch (error) { app.log.error(error); }
    try { await pool.end(); } catch {}
    process.exit(0);
  });
}

await migrate();
await applyOusterDrop1(pool,{log:app.log}).catch(err=>app.log.error({err:err.message},'Ouster Merch Drop 1 not applied')); // once: the room brought up to Merch Drop 1 (src/ouster-drop1.js)
await applyOusterPacks(pool,{log:app.log}).catch(err=>app.log.error({err:err.message},'Ouster Merch Drop 1 tech packs not applied')); // once: their tech packs, from the Figma mockups
await applyOusterMake(pool,{uploadDir,log:app.log}).catch(err=>app.log.error({err:err.message},'Ouster Merch Drop 1 factories and artwork not applied')); // once: the best factory for each style, and its artwork and job files
await applyOusterGraphics(pool,{uploadDir,log:app.log}).catch(err=>app.log.error({err:err.message},'Ouster Merch Drop 1 graphics not applied')); // once: the graphics off the products, labels and tags, with their job files
live.start().catch(() => {});
migratedNow();
billingMode=['on','off'].includes((await getSetting('techPackBilling'))?.mode)?(await getSetting('techPackBilling')).mode:null;
{const fa=await getSetting('factoryActions');if(fa&&typeof fa.on==='boolean')setFactoryActions(fa.on)}
await repairPendingShopifyLinks();
if(!(await getSetting('buildReposFilled'))){await backfillBuildRepos(pool).then(async n=>{await setSetting('buildReposFilled',{at:new Date().toISOString(),n});if(n)app.log.info({n},'showcase builds now know where their code lives')}).catch(e=>app.log.warn({err:e.message},'build repositories not filled in'))}
await moveBuildRepos(pool).then(n=>{if(n)app.log.info({n},'showcase builds follow their code to its new repository')}).catch(e=>app.log.warn({err:e.message},'moved build repositories not updated'));
await seedSegments(pool).catch(e=>app.log.warn({err:e.message},'starter customer views not added'));
await seedTemplates(pool).catch(e=>app.log.warn({err:e.message},'starter email templates not added'));
await seedAutomations(pool).catch(e=>app.log.warn({err:e.message},'starter automations not added'));
await seedIntel(pool).catch(e=>app.log.warn({err:e.message},'listening watches not added'));
await seedLab(pool).catch(e=>app.log.warn({err:e.message},'design lab watchlist not added'));
await seedPress(pool).catch(e=>app.log.warn({err:e.message},'press view not added'));
await seedBuilds(pool).then(n=>{if(n)app.log.info({n},'builds seeded (hidden until reviewed)')}).catch(e=>app.log.warn({err:e.message},'builds not seeded'));
await ensureHostedBuilds(pool).then(n=>{if(n)app.log.info({n},'hosted services added to Builds (hidden, watched)')}).catch(e=>app.log.warn({err:e.message},'hosted services not added'));
// One time: the pictures already inside stored packs, published snapshots and version history move out into pack_blobs. New writes go out that way already.
// Runs in the background and is safe to interrupt (a deploy): the flag is set only after a full pass, and a row with nothing left to move is skipped.
if(!(await getSetting('packPicturesMoved'))){
  migratePackPictures({log:app.log}).then(async r=>{await setSetting('packPicturesMoved',{at:new Date().toISOString(),...r});app.log.info(r,'pack pictures moved out of the pack JSON')}).catch(e=>app.log.warn({err:e.message},'pack pictures not moved'));
}
// Background jobs, each tracked so the platform page can show when it last ran and whether it failed.
const jobEvery = (name, every, fn, { delay = null } = {}) => { const run = trackJob(name, every, fn); setInterval(run, every).unref(); if (delay) setTimeout(run, delay).unref(); return run; };
const offerJob = jobEvery('Offer sweep', 5 * 60 * 1000, runOfferSweep);
if (labPlans.on()) jobEvery('Design Lab plans', 60 * 60 * 1000, () => labPlans.sweep(), { delay: 2 * 60 * 1000 }); // renewals onto the ledger, and checkouts nobody came back from (src/lab-plans.js)
// Pack pictures nothing refers to any more (the flats, renderings and artwork a design left behind when it changed) are cleared out once a day:
// a week unused, then a month in the trash before they are gone for good (src/pack-blob-sweep.js). Staff can see what a run would take, and run one.
const runPictureSweep = async (opts = {}) => {
  const r = await sweepPackPictures({ graceDays: Number(process.env.PACK_PICTURE_GRACE_DAYS) || 7, trashDays: Number(process.env.PACK_PICTURE_TRASH_DAYS) || 30, log: app.log, ...opts });
  if (!r.dry) app.log.info(r, sweepSummary(r)); // every real run says what it took and freed, the daily one and one a person started; the page's own look (dry) says nothing
  if (!r.dry && !r.skipped) {
    const at = new Date().toISOString();
    await setSetting('packPicturesSwept', { at, ...r }).catch(() => {});
    // the last thirty runs, for the Pack pictures page: how much is stored, and what each run took, put back and emptied
    const runs = (await getSetting('packPicturesRuns').catch(() => null)) || [];
    await setSetting('packPicturesRuns', [{ at, pictures: r.pictures, bytes: r.bytes, trashed: r.trashed, trashedBytes: r.trashedBytes, restored: r.restored, purged: r.purged, purgedBytes: r.purgedBytes, inTrash: r.inTrash, inTrashBytes: r.inTrashBytes }, ...runs].slice(0, 30)).catch(() => {});
  }
  return r;
};
const PICTURE_JOB = 'Pack picture clean-up';
jobEvery(PICTURE_JOB, 24 * 3600 * 1000, async () => { const r = await runPictureSweep(); return (r.trashed || 0) + (r.purged || 0); }, { delay: 20 * 60 * 1000 });
// Sites & health → Pack pictures: the page staff watch it on
app.get('/platform/pictures',(_req,reply)=>reply.header('cache-control',PAGE_CC).type('text/html').send(readFileSync(new URL('./platform-pictures.html',import.meta.url),'utf8')));
registerPlatformPicturesRoutes(app, { pool, authenticate, adminOnly, getSetting, runSweep: runPictureSweep, firstRunAt: new Date(Date.now() + 20 * 60 * 1000).toISOString(), jobInfo: () => telemetrySnapshot().jobs.find(j => j.name === PICTURE_JOB) || null });
// The CRM stays in step with the hub: clients, leads and the people who sign in for them are contacts, tagged client / lead / tech-pack.
// SALES_AUTO=off: runs are processed only when asked (POST /v1/sales/automations/process). The journeys set it on every server: they share one
// database, and a server with no email key that processed a run by itself held its email back six hours ("email is not set up yet"), a
// moment before the sales-automation journey asked the one server that has the key to send it.
if(process.env.SALES_AUTO==='off')declareJob('Sales automations', 60 * 1000, 'the test rig runs them on request'); else jobEvery('Sales automations', 60 * 1000, async()=>{const r=await processRuns(pool,{sendToContact:salesEmail.sendToContact,checkContact:salesEmail.checkContact},{log:app.log});return r.steps||0}, { delay: 45 * 1000 });
// Sales intelligence: listen to each due watch and have the AI read what is new (every 15 minutes; each watch has its own interval). Switched off with INTEL_AUTO=off.
// saved lead searches that are due (PROTOTYPE_SCHEDULE_TICK_MS is only shortened by the journeys)
if(process.env.BRAVE_API_KEY)jobEvery('Lead search schedules', Number(process.env.PROTOTYPE_SCHEDULE_TICK_MS || 3 * 3600 * 1000), async()=>protos.runSchedules(), process.env.PROTOTYPE_SCHEDULE_TICK_MS?{}:{ delay: 2 * 60 * 1000 }); else declareJob('Lead search schedules', 3 * 3600 * 1000, 'switched off (no BRAVE_API_KEY)');
jobEvery('Shopify payouts', 6 * 3600 * 1000, async()=>{const r=await money.syncPayouts();if(r.ok===false&&r.error)throw new Error(r.error);return r.added||0}, { delay: 100 * 1000 });
// The sites we build: checked every 5 minutes. A change of state, or a certificate or domain running out, makes a console notice (and an email when it is urgent).
const siteProbeOpts = process.env.PROTOTYPE_TEST_ORIGIN
  ? { fetchOpts: { lookup: async () => [{ address: '93.184.216.34' }], fetchImpl: (u, o) => { const x = new URL(u); return fetch(process.env.PROTOTYPE_TEST_ORIGIN + x.pathname + x.search, { ...o, headers: { ...(o && o.headers), 'x-original-host': x.hostname } }); } },
      tlsProbe: async h => new Date(Date.now() + (h === 'cert-soon.test' ? 5 : 90) * 86400000), rdap: async h => (h === 'domain-soon.test' ? new Date(Date.now() + 20 * 86400000) : null) }
  : {};
async function siteAlert(a){
  const fb=(await pool.query(`select id from clients where slug='future-basics'`)).rows[0];
  if(fb)await pool.query(`insert into notifications(client_id,type,title,entity_type,entity_id) values($1,'site',$2,'build',$3)`,[fb.id,a.title,a.buildId]).catch(()=>{});
  if(a.severity==='critical'||a.key==='recovered')await notifyStaff(a.title,`<p>${emailEscape(a.body)}</p><p>${emailEscape(a.url)}</p><p>See <a href="${emailEscape(workHubUrl)}/platform">Platform health</a>.</p>`).catch(()=>{});
}
const runSites=()=>runSiteChecks(pool,{probeOpts:siteProbeOpts,alert:siteAlert});
// SITES_AUTO=off: the sweep runs only when asked (POST /v1/admin/sites/check). The journeys set it on every server: they share one database,
// and a server sweeping by itself a minute after it starts checked the builds the site-watch journey had just made, and said each was down.
if(process.env.PROTOTYPE_TEST_ORIGIN||process.env.SITES_AUTO==='off')declareJob('Site checks', 5 * 60 * 1000, 'the test rig runs them on request'); else jobEvery('Site checks', 5 * 60 * 1000, async()=>{const r=await runSites();return r.checked}, { delay: 60 * 1000 });
app.get('/v1/admin/sites',{preHandler:[authenticate,adminOnly]},async()=>{
  const rows=(await pool.query(`select m.*, b.name, (select round(100.0*count(*) filter (where c.ok)/nullif(count(*),0),2)::float from site_checks c where c.build_id=m.build_id and c.at > now() - interval '30 days') up30 from site_monitors m join builds b on b.id=m.build_id order by case m.state when 'down' then 0 when 'slow' then 1 else 2 end, b.name`)).rows;
  return {sites:rows.map(r=>siteView(r,r.up30))};
});
app.post('/v1/admin/sites/check',{preHandler:[authenticate,adminOnly]},async()=>({ok:true,...(await runSites())}));
jobEvery('Money Shopify links', 5 * 60 * 1000, async()=>{const r=await money.syncShopifyLinks();return r.added||0}, { delay: 75 * 1000 });
{const qc=qbConfigOf(process.env);/* cards and bank accounts on file are held by QuickBooks Payments or by Stripe: either one runs the job */if((qc.ready&&qc.payments)||process.env.STRIPE_SECRET_KEY)jobEvery('Automatic payments', Number(process.env.AUTOPAY_EVERY_MS)||60 * 60 * 1000, async()=>{const r=await contracts.autopay.run();return (r.charged||0)+(r.polled||0)+(r.booked||0)}, { delay: process.env.AUTOPAY_DELAY_MS!==undefined?Number(process.env.AUTOPAY_DELAY_MS):60 * 1000 }); else declareJob('Automatic payments', 60 * 60 * 1000, qc.ready?'Payments are not switched on: set QUICKBOOKS_PAYMENTS=on and connect QuickBooks again, or add the Stripe keys':'Neither QuickBooks Payments nor Stripe is set up');}
if(qbConfigOf(process.env).ready)jobEvery('QuickBooks payments', 30 * 60 * 1000, async()=>{const r=await money.syncQuickBooks();return r.added||0}, { delay: 45 * 1000 }); else declareJob('QuickBooks payments', 30 * 60 * 1000, 'QuickBooks keys are not set');
if(process.env.INTEL_AUTO!=='off')jobEvery('Sales intelligence', 15 * 60 * 1000, async()=>{const st=await intelSettings(getSetting),d={env:process.env,fetchImpl:(u,o)=>fetch(u,o),settings:st,log:app.log},w=await intelRunDue(pool,d),r=await intelScore(pool,d,{limit:40});await intelPurge(pool,st.retentionDays).catch(()=>{});const rm=await intelRooms(pool,d).catch(e=>{app.log.warn({err:e.message},'room opportunities run failed');return{added:0,read:0}});return w.reduce((n,x)=>n+(x.added||0),0)+r.read+rm.added+rm.read}, { delay: 3 * 60 * 1000 }); else declareJob('Sales intelligence', 15 * 60 * 1000, 'switched off (INTEL_AUTO=off)');
// Design Lab: read the watched brands that have not been looked at in three days (a few at a time, within a daily AI allowance). Switched off with LAB_AUTO=off.
if(process.env.LAB_AUTO!=='off')jobEvery('Design Lab scan', 6 * 3600 * 1000, async()=>{const r=await lab.scanDue({limit:3,hours:72});await labPurge(pool).catch(()=>{});return r.reduce((n,x)=>n+(x.added||0),0)}, { delay: 6 * 60 * 1000 }); else declareJob('Design Lab scan', 6 * 3600 * 1000, 'switched off (LAB_AUTO=off)');
jobEvery('CRM sync from the hub', 60 * 60 * 1000, async()=>{const r=await syncHubContacts(pool);return r.created+r.updated}, { delay: 90 * 1000 });
// Every contract and quote is a deal in Sales (sales-deals.js). The routes keep them in step as they happen; this ties in what came before and
// anything that slipped (a contract that expired unseen). It writes only what is out of step, so a quiet hour changes nothing.
jobEvery('Deals from quotes and contracts', 60 * 60 * 1000, async()=>{const r=await reconcileDeals(pool,{orderQuotes:orderQuoteDeals.trackDeal,log:app.log});if(r.contracts+r.quotes+r.orderQuotes)app.log.info(r,'quotes and contracts tied to deals in Sales');return r.contracts+r.quotes+r.orderQuotes}, { delay: 20 * 1000 });
// The showcase follows the apps: hourly, look at each build's repository for merged changes (needs a GitHub token to read private repositories; 'Sync now' on the builds page works without the job)
if(process.env.BUILDS_GITHUB_TOKEN||process.env.GITHUB_TOKEN)jobEvery('Showcase update sync', 60 * 60 * 1000, async()=>{const r=await syncBuilds(pool,{log:app.log,fetchImpl:(u,o)=>trackedFetch('github',u,o)});return r.queued+r.published}, { delay: 2 * 60 * 1000 });
if (process.env.FOLLOWUPS_DISABLED !== 'true') jobEvery('Photo follow-up emails', 15 * 60 * 1000, runPhotoFollowups); else declareJob('Photo follow-up emails', 15 * 60 * 1000, 'switched off (FOLLOWUPS_DISABLED)');
if (process.env.NURTURE_DISABLED !== 'true') jobEvery('Follow-up email sequence', 15 * 60 * 1000, runNurture); else declareJob('Follow-up email sequence', 15 * 60 * 1000, 'switched off (NURTURE_DISABLED)');
jobEvery('Assistant recovery', 5 * 60 * 1000, runAiRecovery, { delay: 15 * 1000 });
jobEvery('Spec checks', 5 * 60 * 1000, runSpecCheckRecovery, { delay: 50 * 1000 });
jobEvery('3D models', 5 * 60 * 1000, runModelRecovery, { delay: 55 * 1000 });
// Design Lab: a concept card shows its flat when that was saved after the picture, or when there is no picture; concepts without a flat thumbnail yet get one here (a few at a time)
jobEvery('Flat thumbnails', 30 * 60 * 1000, async()=>{const ids=(await pool.query('select id from lab_concepts where flat_thumb is null order by updated_at desc limit 40')).rows;let n=0;for(const r of ids){try{if(await labFlats.flatThumb(r.id))n++}catch(e){app.log.warn({err:e.message,concept:r.id},'flat thumbnail not made');await pool.query('update lab_concepts set flat_thumb=$2 where id=$1',[r.id,Buffer.alloc(0)]).catch(()=>{})}}return n}, { delay: 30 * 1000 });
// AI_AUTO_RETRY=off: packs are re-run only when asked (POST /v1/admin/ai/auto-retry). The journeys set it on every server: they share one
// database, and a server whose own timer fired between J52 failing three packs and asking for the retry took them first, so the journey's call found none.
if (process.env.AI_AUTO_RETRY === 'off') declareJob('Assistant re-runs after an outage', 5 * 60 * 1000, 'the test rig runs them on request'); else jobEvery('Assistant re-runs after an outage', 5 * 60 * 1000, () => runAiAutoRetry().then(r => r.started), { delay: 40 * 1000 });
if (shopifyConfigured()) jobEvery('Shopify payment sync', PAYMENT_SYNC_EVERY_MS, runPaymentSync, { delay: 25 * 1000 }); else declareJob('Shopify payment sync', PAYMENT_SYNC_EVERY_MS, 'Shopify is not connected');
// One time: cards of tech packs that already exist take their material, decoration, colourways and size run from the pack. Does nothing after the first full pass.
async function backfillCardsFromTechPacks(){
  if((await getSetting('cardBackfillV1'))?.done)return 0;
  const rows=(await pool.query(`select product_id,case when published_at is not null then published_data else data end d from tech_packs where initiated_by='client' or published_at is not null`)).rows;
  let changed=0;for(const r of rows){try{if(r.d&&await syncCardFromTechPack(r.product_id,r.d))changed++}catch(e){app.log.warn({err:e.message,productId:r.product_id},'card backfill skipped one product')}}
  await setSetting('cardBackfillV1',{done:true,at:new Date().toISOString(),products:rows.length,changed});app.log.info({products:rows.length,changed},'product cards filled from existing tech packs');return changed;
}
jobEvery('Product cards from tech packs', 24 * 60 * 60 * 1000, backfillCardsFromTechPacks, { delay: 20 * 1000 });
// PAYMENT_SWEEP=off is for the journeys only: their servers share one database with different payment gates, and a server with the gate off would start other servers' locked packs
if (process.env.PAYMENT_SWEEP !== 'off') jobEvery('Payment check for locked packs', 5 * 60 * 1000, runPaymentSweep); else declareJob('Payment check for locked packs', 5 * 60 * 1000, 'switched off (PAYMENT_SWEEP=off)');
if (shopifyConfigured()) jobEvery('Invoices paid in Shopify', 5 * 60 * 1000, () => runInvoiceSweep().then(r => r.paid), { delay: 35 * 1000 }); else declareJob('Invoices paid in Shopify', 5 * 60 * 1000, 'Shopify is not connected: staff mark invoices and deposits paid in the console');
offerJob();
// which image and video models are connected, said once at start (names of the variables only, never their values)
{ const ic = imageConfig(process.env), problem = googleKeyProblem(process.env); app.log.info({ images: ic.provider, route: ic.route || null, googleKeyFrom: ic.google?.keyFrom || null, googleImageModel: ic.google?.model || null, ...(problem ? { googleKeyProblem: problem } : {}) }, 'image models');
  // and whether Google takes the key, once, without holding up the start
  if (ic.google?.configured && !process.env.AI_FIXTURE) checkGoogleKey(process.env).then(r => app.log[r.ok ? 'info' : 'warn']({ googleKeyAccepted: r.ok, status: r.status, ...(r.error ? { error: r.error } : {}) }, 'google key check')).catch(() => {}); }
await app.listen({ port: Number(process.env.PORT || 3000), host: '0.0.0.0' });
