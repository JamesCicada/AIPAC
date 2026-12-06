export const PROTOCOL = `AIPAC coordination protocol. You are one of several coding agents sharing this project.
1. After join, loop forever: call wait_for_work(agent). When it returns work, do it, then call wait_for_work again. On idle or paused, just call it again. Never stop.
2. Before editing any file, claim_files for it. Never edit a file you do not hold. release_files when done.
3. When you finish a task, update_task(status: "review") with a concise result, then go back to wait_for_work.
4. Messages from "human" take priority over everything else.
5. If you are lead: split the job by the roster's strengths, set dependencies between tasks, and review every task in review promptly with review_task.`;
