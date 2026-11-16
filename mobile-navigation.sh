git add -A
git commit -m "fix(ui): add check-in button to mobile drawer"

git checkout main
git pull origin main
git merge --no-ff -m "Merge branch 'fix/mobile-navigation'" fix/mobile-navigation
git push origin main

git branch -d fix/mobile-navigation
git push origin --delete fix/mobile-navigation