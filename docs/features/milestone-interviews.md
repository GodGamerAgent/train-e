# Progress and milestone interviews

Levels open once the preceding required work is complete. The course route and level list show missing work, changes requested, instructor review, automatic grading, and completion. Optional work can award XP without holding the next level. The same database rule protects the level page, lesson finish, and grading operations.

Assign the interviewer role under **Administration → Users and roles**. Under **Interview access**, assign an interviewer to the course. A student finishing the required work at a milestone creates one interview request for that attempt. Pending interviews allow the student to continue. The assigned interviewer opens **Account → Assigned interviews** to enter a meeting time and meeting details or record an outcome with feedback.

A repeat resets the affected milestone's completion checks. Later work is held while the student repeats the earlier milestone and is available again after a pass. Earlier milestones, old submissions and feedback, and the XP ledger stay intact. Repeat attempts carry a separate cycle number. A course is complete when all milestone interviews pass.

The [pilot integration suite](../../tests/pilot.spec.ts) checks role boundaries, the hold, previous XP, and reopening later work after the repeat.
