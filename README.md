# Quiz XML Preview

Live preview for **Moodle quiz questions in Moodle XML format**, right inside VS Code – similar to the existing GIFT preview extensions.

*Deutsche Beschreibung weiter unten.*

## Features

- **Live preview** next to the editor, updates while you type
- **Question types:** multiple choice (single & multiple answer), true/false, short answer, numerical, essay, matching, cloze / multianswer (all subtypes: `MC`, `MCV`, `MCH`, `MR`, `MRH`, `SA`, `SAC`, `NM` …), drag and drop into text (ddwtos), select missing words (gapselect), calculated (calculated, calculatedsimple, calculatedmulti), ordering, description, random questions; other types are shown in a simplified form
- **Categories** shown as sections (`$course$/top/…` is shortened)
- **Images:** embedded files (`@@PLUGINFILE@@` + base64 `<file>`) and relative image paths
- **Show / hide answers:** grades (%), correct answers and grader information
- **Self-test mode:** with answers hidden you can fill in cloze gaps – they turn green, yellow or red
- **Show / hide feedback:** per-answer, combined, general feedback and hints
- **Filter** questions by name or text
- **Follows the editor:** scroll or click in the XML and the preview moves to the matching question
- **Jump to source:** click a question name to jump to its `<question>` element
- Follows your VS Code theme (light / dark)
- XML errors are reported; the last valid preview stays visible (dimmed)

The preview interface is in German.

## Usage

| Action | How |
| --- | --- |
| Open preview to the side | Preview icon in the editor title bar · `Cmd/Ctrl+K V` · command *Moodle XML: Vorschau seitlich öffnen* |
| Open preview in current tab | `Cmd/Ctrl+Shift+V` · right-click an `.xml` file in the Explorer |

## Settings

| Setting | Default | Description |
| --- | --- | --- |
| `moodleXmlPreview.showAnswers` | `true` | Show correct answers by default |
| `moodleXmlPreview.showFeedback` | `true` | Show feedback by default |
| `moodleXmlPreview.scrollPreviewWithEditor` | `true` | Move the preview along when scrolling or clicking in the XML |

---

## Deutsch

Live-Vorschau für Moodle-Quizfragen im **Moodle-XML-Format** direkt in VS Code.

- Vorschau seitlich öffnen: Vorschau-Symbol oben rechts im Editor oder `Cmd/Ctrl+K V`
- Unterstützt alle gängigen Fragetypen inkl. Lückentext (Cloze), Zuordnung, Drag & Drop, berechnete Fragen
- Lösungen und Feedback ein-/ausblendbar, Selbsttest für Cloze-Lücken, Filter, Sprung zum Quelltext
- Die Vorschau folgt dem Editor beim Scrollen und Klicken im XML
- Eingebettete Bilder werden angezeigt, das Design folgt dem VS-Code-Theme

---

*Moodle is a registered trademark of Moodle Pty Ltd. This extension is an independent project and is not affiliated with, endorsed or sponsored by Moodle Pty Ltd.*
