# Interactive lessons

An assigned instructor can add an **Interactive lesson** block in the Visual lesson editor. Paste source or upload one matching `.html`, `.css`, or `.js` text file per tab. Files can contain up to 40,000 characters each. Press **Run preview** to run the draft and choose **Phone (375 px)** to check its narrow layout. The block preview, **Render** mode, and published student lesson use the same renderer.

Use **Save draft** and **Publish** as usual. Students see the files from their pinned publication. The Raw editor preserves interactive blocks as fenced `train-e-lesson` blocks with three files represented in JSON. [Course publishing](course-publishing.md)

## Start the renderer

Apply the database migrations, open Train-e at `http://localhost:3000`, and run `npm run lesson:frame` in a second terminal. The renderer runs at `http://127.0.0.1:3001`. Use the app’s `localhost` address so the app and frame have distinct hostnames.

| Setting | Purpose |
| --- | --- |
| `NEXT_PUBLIC_LESSON_FRAME_URL` | Public renderer origin. Set it before building Next.js for deployment. |
| `TRAIN_E_SITE_URL` | Exact app origin allowed to embed the renderer and send lesson source. |
| `LESSON_FRAME_HOST`, `LESSON_FRAME_PORT` | Bind address and port for the standalone Node renderer. |

Deploy the renderer on a dedicated cookieless HTTPS domain outside the app’s cookie domain. It serves a renderer shell and a health endpoint and can run with only its own settings. The app sends the three files once to the sandboxed frame. The opaque frame origin prevents lesson scripts from reading the app DOM or cookies. The sandbox blocks popups, top navigation, and form submission. The frame’s content policy blocks fetch requests, external scripts, and remote images. Images and fonts can be embedded as data URLs. Put executable scripts in the JavaScript tab. Platform navigation and controls stay in Train-e. [Renderer](../../scripts/lesson-frame.mjs) · [Browser sandbox behavior](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/iframe#sandbox)

## Manual check

1. As an assigned instructor, open `/courses/full-stack-development?edit=1`, select an open lesson, and choose **+ Interactive lesson**. Paste `<button id="change">Change text</button><p id="result">Ready</p>` into HTML. Upload a `.css` file with `#change { color: royalblue; }`.
2. Paste `document.querySelector('#change').onclick = () => { document.querySelector('#result').textContent = 'Changed'; };` into JavaScript. Select **Run preview** and click **Change text** at both preview widths. Expect the blue button to change the text to **Changed**.
3. Save, reload the editor, and publish. In a student session enrolled on that publication, open the lesson at desktop and phone widths and repeat the interaction. The browser test also checks that lesson scripts cannot read the parent document or frame cookies. [Browser test](../../tests/lesson-builder.spec.ts)

## Completion and exercises

Expand **Lesson completion** beneath the lesson editor. Set the lesson's XP, choose the Train-e finish button or an interactive lesson script, and attach quizzes or coding problems from the same level. Each exercise has its own XP. Mark an attachment required if a student needs to pass it to finish the lesson.

An interactive lesson can call `trainE.finish()` from a button or once its own exercise reaches the finish point. Copy the generated `trainE.openExercise("…")` call from the attachment settings to open that exercise in the course workspace. Train-e handles both actions through the active frame's message channel. A student can record the finish action before or after passing the required exercises.

The course overview places the train at the next required stop. Completing a level's required activities opens the next level. The map and its completed stops follow each learner's pinned publication.
