# Design system and component preview

Open the [component preview](http://localhost:3000/dev/components) using `npm run dev`. Use it without a role or account. Production builds return 404 on the preview path. The homepage entry point appears during development.

| Component | Behavior |
| --- | --- |
| Theme and layout | Dark mode uses canvas `#000000`, primary text `#FFFFFF`, and accent `#0673F9`. Light mode uses a pale canvas, navy text, and a deeper blue accent. The sun or moon in the header switches modes and remembers the choice in the browser. The cards stack in one column on narrow screens and form two columns when space permits. |
| Buttons | Primary and secondary actions announce feedback in a live status region. A disabled button skips keyboard tab order. Buttons use a fully rounded shape and keep each label on one line. Action groups wrap at narrow widths. Blue buttons use black text for contrast. |
| Form fields | **Check email** verifies the email format in the browser. It shows an inline message, refocuses invalid input, and preserves the typed value for correction. A valid entry shows success. |
| Status indicators | **Complete**, **Pending**, **Locked**, and **Needs changes** pair visible text with a symbol and color. All four are sample display states. |
| Dialog | **Open dialog** opens a native modal and focuses **Preview label**. The label must contain a non-whitespace character and can be up to 80 characters. **Save label** shows the value on the preview. **Cancel** and Escape close the modal, preserve the draft, and return focus to the opener. |
| Responsive content | The long sample activity title wraps. The labeled, keyboard-focusable code and table regions can scroll horizontally when their contents exceed the available width. |

The [fixtures](../../app/dev/components/fixtures.ts) reset on reload. The form actions run synchronously and use no network requests or persistence. Validation errors can be retried in place. The dialog and form logic live in the [preview client](../../app/dev/components/component-demos.tsx), while the [UI primitives](../../components/ui.tsx) and [theme](../../app/globals.css) are shared. The [browser tests](../../tests/component-preview.spec.ts) cover responsive layout, overflow, focus, and form outcomes.

## Manual verification

1. Run `npm run dev`. As a visitor, open [http://localhost:3000/dev/components](http://localhost:3000/dev/components). Set responsive mode to **320 × 568**, **375 × 667**, **768 × 1024**, **1024 × 768**, then **1440 × 900**. Try **667 × 375** for landscape. The swatches show the colors of the active theme. Cards stack on the narrow layouts and the whole page fits the viewport width. On narrow screens, scroll the code and table inside their own regions. The long activity title stays readable.
2. Reload the page, Tab to **Skip to content**, and press Enter. Tab to **Primary** and press Enter. Expect a visible blue focus ring and **Primary action selected.** Tab to **Secondary** and press Space for **Secondary action selected.** Tab again and confirm focus goes directly to **Email address**.
3. Enter `student` and choose **Check email**. Expect an inline format error and the typed value to remain in the focused field. Replace it with `student@example.org` and check again. Expect **Email format looks good.**
4. At each viewport, choose **Open dialog**. Expect the dialog to fit the viewport and put focus on **Preview label**. At a narrow width, type `Week one`, press Escape, and confirm focus returns to **Open dialog**. Reopen and confirm the draft is present. Tab to **Save label** and press Enter. Expect **Saved label: Week one** on the page. In a short viewport, any vertical scrolling should stay inside the dialog while it is open.
