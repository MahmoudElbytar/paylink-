from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, PageBreak, Table, TableStyle
from reportlab.lib.pagesizes import A4
from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.styles import ParagraphStyle as PS
from reportlab.lib.units import mm
from pathlib import Path
from xml.sax.saxutils import escape
import sys
D='#12223A'; A='#075C61'; G='#485A6B'; W='#FFFFFF'; L='#E8F2F3'
c=lambda x:colors.HexColor(x)
title=PS('title',fontName='Helvetica-Bold',fontSize=31,leading=34,textColor=c(D),spaceAfter=14)
h=PS('h',fontName='Helvetica-Bold',fontSize=15,leading=18,textColor=c(A),spaceBefore=15,spaceAfter=7)
p=PS('p',fontName='Helvetica',fontSize=11.2,leading=16,textColor=c(D),spaceAfter=8)
small=PS('small',parent=p,fontSize=9,leading=13,textColor=c(G))
th=PS('th',parent=small,fontName='Helvetica-Bold',textColor=c(W))
td=PS('td',parent=small,textColor=c(D))
story=[]
def para(s,style=p):story.append(Paragraph(s,style))
def section(num,name):para('PHASE 2 / '+num,small);para(name,title)
def head(s):para(s,h)
def box(s):
    t=Table([[Paragraph(s,p)]],colWidths=[172*mm])
    t.setStyle(TableStyle([('BACKGROUND',(0,0),(-1,-1),c(L)),('LEFTPADDING',(0,0),(-1,-1),12),('RIGHTPADDING',(0,0),(-1,-1),12),('TOPPADDING',(0,0),(-1,-1),10),('BOTTOMPADDING',(0,0),(-1,-1),7)]));story.append(t)
def table(headers,rows,widths):
    t=Table([[Paragraph(escape(x),th) for x in headers]]+[[Paragraph(escape(x),td) for x in row] for row in rows],colWidths=[x*mm for x in widths],repeatRows=1)
    t.setStyle(TableStyle([('BACKGROUND',(0,0),(-1,0),c(A)),('ROWBACKGROUNDS',(0,1),(-1,-1),[c(L),c(W)]),('VALIGN',(0,0),(-1,-1),'TOP'),('TOPPADDING',(0,0),(-1,-1),7),('BOTTOMPADDING',(0,0),(-1,-1),6),('LEFTPADDING',(0,0),(-1,-1),9)]));story.append(t)
def new():story.append(PageBreak())

section('01','PayLink: final system')
para('NestJS · PostgreSQL · Docker Compose · GitHub Actions',h)
para('Phase 2 technical report prepared from the supplied Phase 1 repository snapshot. Classroom simulation only: no real funds, billers or customer data.')
box('<b>Verified locally:</b> 33 automated tests passed; 95.68% instrumented line coverage. The rebuilt Docker Compose stack passed its health check, HTTP smoke, ElectroCo-during-AquaCo-outage check, and synthetic demo.')
head('Problem and scope')
para('PayLink simulates paying utility bills from an EGP wallet. It quotes fees, checks payment limits and holds the total before calling a biller. Confirmation captures the hold; a definite failure releases it. A timeout with an unknown outcome does not return money.')
para('The build covers Accounts and Wallet, Biller Catalog, Payment Processing, Biller Integration, Fees and Commissions, Notifications, fraud rules and settlement reconciliation. It provides 30 documented HTTP operations and 18 relational business tables, plus the migration ledger.')
head('Cloud and course status')
para('The repository workflow, images, rollback guide and demo script are provided. Docker Compose was rebuilt and run locally. GitHub Actions run 51608791491 passed build-test and compose-smoke for pushed head 429a4e0484fbc478273622b8ac6fcb7a1a5739b6; the main-only deploy-local job was skipped. An isolated local Compose code-image rollback to prior Phase 2 commit cf41044 and back passed against a disposable migrated database; this is not a team-managed deployment or production backup/restore. PR #1 merged the branch, but no review is recorded. The earlier failed main run has no logs and remains unexplained. There is no verified remote final tag or demo video.')
head('Team roles and review status')
para('Role leads supplied by the user: Seif / Requirements and product; Mahmoud / Quality and DevOps; Momen / Architecture; Aly / Backend and integration. The repository remains public by user choice although the brief specifies private. PR #1 merged, but GitHub records no formal reviews. No demo is recorded. The user reports a course upload; verify that it contains this updated PDF.')
new()
section('02','Architecture and decisions')
box('HTTP/API → payment policy → PostgreSQL ledger and event table<br/>Payment orchestration → biller factory → mock adapters<br/>Worker → notifications, re-queries and reconciliation')
head('Transactional boundary')
para('The wallet row is locked while checking available funds and creating the hold. Balance is the sum of signed ledger entries in integer piasters. State, ledger effects and their audit records commit together. The biller HTTP request occurs after the database transaction so an external delay does not keep the wallet locked.')
para('An account-scoped idempotency key plus a request fingerprint distinguishes a retry from an unrelated payment. Callback handling locks the payment record and ignores already-final states. Pending jobs and event dedupe keys protect replay boundaries.')
table(['ADR','Alternatives compared','Decision'],[
('001 / style','Layered modular monolith; independent services','Keep transactional rules together; separate background worker process.'),
('002 / communication','Direct calls; in-memory events; persistent event queue; external broker','Use direct calls inside the monolith and a PostgreSQL queue for durable side effects.'),
('003 / ownership','Shared mutable models; owned modules in one DB; DB per service','Wallet owns ledger writes; payment owns state; consumers own delivery/reporting data.'),
],[30,67,75])
head('Quality trade-offs')
para('This setup simplifies local operation but shares one PostgreSQL failure domain. Independent biller adapters isolate protocol errors; the test suite exercises an outage and adapter onboarding. A real production deployment would need vendor contracts, authentication hardening, monitoring, backup testing and scaling evidence.')
new()
section('03','Patterns and ElectroCo v2')
table(['Pattern','Problem and decision','Implementation'],[
('Adapter','Normalize different protocols without putting wire formats in payments.','src/biller-integration/'),
('Factory / registry','Resolve configured billers; register a new integration without changing orchestration.','src/biller-integration/index.ts'),
('Strategy','Reuse exact fee logic at inquiry and payment; vary by tariff and promotion.','src/fees/fees.ts'),
('State policy','Restrict legal state moves, especially Unknown vs. Refunded.','src/payments/state.ts'),
('Chain of Responsibility','Apply account, velocity, amount and daily rules in a clear order.','src/policy/fraud.ts'),
],[37,86,49])
para('The durable event queue and worker are additional design elements, not counted among the five required patterns.',small)
head('Change request')
para('ElectroCo v2 moves amounts to integer piasters and signs the method, path and body with HMAC-SHA256. The integration translates these wire details back to the same domain contract. Source-level footprint: electroco.ts, the v2 route in mock-billers/server.py, and tests in adapters.spec.ts. The v1 mock path remains available.')
para('No historical v1-to-v2 remote diff is claimed: the supplied Phase 1 project did not contain a working v1 adapter. The v2 path and shared wallet/payment behavior were verified in the current build.')
head('AI review')
para('The team reports that the first backend stored AquaCo refusal reasons but returned only Refunded. A failing test exposed the omission; the final response now includes the reason, and the hard-case test verifies it. Together with the ledger/schema inconsistency in prompt-log entry 5, two genuine wrong-answer examples are documented. The AquaCo prompt is summarized, not quoted verbatim. Pattern-and-tdd-evidence.md now records the Phase 1 absence baseline, current source excerpts and test names. Original prompts/answers for Strategy, State and Chain, and teammate critiques, still need team records; no teammate review is recorded on merged PR #1.')
new()
section('04','Test results and TDD')
table(['Hard case','Verified outcome'],[
('1 / Duplicate','Same reference, one biller call and one charge; incompatible key reuse conflicts.'),
('2 / Timeout','Adapter times out; payment stays Unknown with funds held, queues notification and later re-queries.'),
('3 / Refusal','AquaCo refusal transitions Failed → Refunded and returns the hold; failure reason is available.'),
('4 / Concurrency','100 simultaneous payments against one wallet: one completes, 99 reject, zero balance.'),
('5 / SMS outage','Payment remains Completed; SMS is marked undelivered after three retries.'),
('6 / Duplicate callback','TopUpNet success completes once; repeat is ignored and logged.'),
('7 / Settlement mismatch','A settled item that PayLink refunded is reported, not charged again.'),
('8 / New biller','Factory registration and catalog configuration work without shared processing changes.'),
],[50,122])
head('Coverage and throughput')
para('Five Jest suites, 33 tests; instrumented line coverage 95.68%, statements 89.56%, branches 74.62%, functions 94.73% (main.ts excluded). Lint and build passed. The suite verifies the daily limit counts service fees and 100 parallel same-wallet payments do not overdraw. The isolated local Compose benchmark offered 110 requests/s for 60 seconds with 100 connections: 6,566 completed payments in 60.53 seconds, 109.44/s average, 101/s minimum sampled rate, 283.354 ms p95, and zero errors, timeouts or non-2xx responses. This synthetic local measurement does not establish production capacity.')
head('Test-first commits')
para('Three features have genuine red, green and refactor runs: reject future settlement dates; expose refusal reasons in payment responses; explain hold releases after a complete settlement confirms absence. The patch preserves those commits, and docs/phase2/evidence contains the targeted test results.')
new()
section('05','Delivery and deployment')
head('Pipeline and release')
para('The rebuilt local Compose stack passed its health check, HTTP smoke, an ElectroCo inquiry/payment/idempotency check with AquaCo stopped, and the synthetic demo. Hosted run 51608791491 passed the locked-dependency, lint, build, PostgreSQL test/coverage and Compose smoke jobs for pushed head 429a4e0484fbc478273622b8ac6fcb7a1a5739b6. The main-only opt-in deployment job was skipped. An isolated local Compose code-image rollback to prior Phase 2 commit cf41044 and back passed against a disposable migrated database; no team-managed deployment or production backup/restore is claimed. PR #1 merged, but no formal review is recorded. The earlier 2026-12-18 main push run failed with zero jobs and no logs; cause unknown.')
para('Rollback: preserve the last healthy SHA and matching images. Back up the database before changes. Roll back code only if compatible with the live schema; otherwise restore into a separate database and verify before switching. See docs/deployment.md.')
table(['Option','Cost and scaling','Main risk'],[
('Team laptop','Uses local hardware; limited by one machine and owner availability.','No uptime guarantee; local recovery and security are team responsibilities.'),
('Cloud VM','Compute, storage and traffic billed; can scale by resizing or adding instances.','Team owns patching, firewall, backups and failover.'),
('Managed containers','Pay for configured compute and traffic, plus database; scale replicas independently.','Provider configuration, cold starts and variable cost; DB remains separate.'),
],[39,79,54])
head('Before handing in')
para('Resolve with the course/team whether the public repository is acceptable; the brief specifies private. PR #1 is already merged without a recorded review, so obtain a genuine teammate review before tagging the release <b>final</b>. Add original pattern prompts/answers and teammate critiques from team records if required. Confirm instructor/TA access, record the eight-minute demo from the actual system, and verify that the course portal has this revised PDF. The main-only deployment job was skipped; the isolated local rollback does not verify a team-managed deployment or production backup/restore.')
para('Known limits: simulated notification delivery; optional NetCo batch and completed-payment refunds are not implemented. Benchmarks are local evidence, not production guarantees.',small)

def footer(can,doc):
    can.setStrokeColor(c(L));can.line(19*mm,17*mm,191*mm,17*mm)
    can.setFillColor(c(G));can.setFont('Helvetica',9)
    can.drawString(19*mm,12*mm,'PAYLINK  /  PHASE 2 TECHNICAL REPORT')
    can.drawRightString(191*mm,12*mm,str(doc.page))
dest=Path(sys.argv[1])
SimpleDocTemplate(str(dest),pagesize=A4,leftMargin=19*mm,rightMargin=19*mm,
 topMargin=20*mm,bottomMargin=23*mm,title='PayLink Phase 2 Technical Report',
 author='PayLink project team (review copy)').build(story,onFirstPage=footer,onLaterPages=footer)
