# Eight-minute demo recording plan

Show the actual stack; use synthetic customer accounts and do not record tokens or secrets. Before recording, run the README procedure, choose the exact release commit and check the workflow/job format on that repository. Keep one wallet funded for the successful payment and the same wallet sufficiently funded for the rejected biller request.

| Time | Screen | What to demonstrate |
| --- | --- | --- |
| 0:00–0:45 | GitHub / terminal | Show the candidate SHA, app, worker, database and biller services; explain available versus held money. |
| 0:45–2:45 | API docs or demo client | Log in, show opening balance, make a successful ElectroCo mock payment, and compare payment history and closing balance. Repeat the same request and key to show the same reference and no second charge. |
| 2:45–4:15 | API docs or demo client | Make an AquaCo request the mock explicitly refuses. Show Failed then Refunded in the history, restoration of the available balance, and the failure notification record. Distinguish this from an Unknown timeout, which holds the funds. |
| 4:15–5:10 | Worker logs / report | Show delivery work handled separately from payment, and a reconciliation result if your running stack has one prepared. Identify which artifacts are local results. |
| 5:10–7:20 | GitHub Actions and deployment terminal | Show the actual build/lint/test/coverage and image work for the same SHA. Show a main deployment job or release-specific team-laptop deployment, then the health check. If local deployment is unverified, do not present a passing smoke job as local deployment. |
| 7:20–8:00 | Tag / README | Show the remote `final` commit if published, the rollback procedure, and one tested reason the ElectroCo change did not affect the payment or wallet rules. |

Discussion practice: What happens if our timeout is 10 seconds and ElectroCo replies at 12 seconds? Explain the difference between a hold, a final charge and a refund. Then try a small fee-rule change from a failing test and explain your commit history.
