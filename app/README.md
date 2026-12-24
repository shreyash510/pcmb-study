# Study app

Shows the study folders as a website, with a daily plan. The only thing it changes in your files is `[ ]` and `[x]`, when you use a switch in the plan.

1. Open a terminal in this folder.
2. First time only: `npm install`
3. `npm start`
4. Open http://localhost:4000

It shows `.md`, `.html` and `.txt` files. Add a file to any study folder, then refresh the page.

To use another port in PowerShell: `$env:PORT=5000; npm start`

To open it from your phone on the same Wi-Fi: `npm run wifi`, then go to `http://YOUR-IP:4000`. Anyone on that Wi-Fi can read the pages and use the switches while it runs.

To give a topic its lesson, write it as a link in the subject list: `- [ ] [Topic name](lesson-file.html)`. The plan then opens that lesson.
