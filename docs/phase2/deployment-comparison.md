# Deployment comparison: local, cloud VM and managed containers

Scope: the same NestJS application, worker and PostgreSQL workload. The mock billers and synthetic data stay on a private demonstration network. Costs below are categories, not provider estimates.

| Option | Cost drivers | Scaling | Operational risks |
| --- | --- | --- | --- |
| Local Docker Compose on a team laptop | Reuses equipment; electricity, disk space and team maintenance time | One machine; add local worker capacity only within CPU, RAM and database limits | Sleep, disconnect, host or disk failure, and manual backups. Appropriate for a reproducible course demo, not public or production traffic. |
| Cloud virtual machine | VM runtime, persistent disks/snapshots, network egress and backup retention; managed DB optional | Resize the VM or add instances with a load balancer; operate PostgreSQL and worker concurrency separately | Team handles OS patches, firewall, monitoring and recovery. A single VM can still be a single failure point. Limit network access and keep backups outside the host. |
| Managed container service + managed PostgreSQL | Container CPU/RAM/requests or running time, database capacity/storage/backups, logs and egress | Scale HTTP tasks independently of the worker and resize database separately; use backlog metrics for the worker rather than HTTP traffic | Recurring service costs and deployment configuration; queue consumers may need an always-on worker. Confirm database connection limits, networking, migration procedure and backup retention before migration. |

Recommendation: keep Compose for assessment and verify the tagged revision on the actual deployment machine. For a pilot with predictable load, a VM trades convenience for control. For a service that needs independently sized API and worker processes without maintaining VM patches, evaluate managed containers and managed PostgreSQL. None of the options makes financial correctness or recovery automatic; run the money tests and a backup/restore exercise before moving real traffic.
