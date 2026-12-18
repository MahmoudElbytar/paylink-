# Repository rules

Use one private team repository; confirm the instructor and TAs can open it.
In Settings, protect main: require a pull request, one teammate approval, status
checks from the workflow, an up-to-date branch, and no force pushes/deletion.
Verify the actual check names after the first workflow run. If your plan does
not permit protection on a private repository, keep it private and ask the
course team rather than claiming the rule is on or making the repository public.

Use a regular merge or a rebase merge that retains each individual commit.
Do not squash graded red → green → refactor history. Mark AI-assisted code in
commit messages when required. Keep the existing phase-1 tag. Push final only
after review and verification, then compare its SHA with the intended release.
