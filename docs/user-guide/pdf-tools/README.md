# Guide PDF builder

Turns the Markdown guides in `docs/user-guide/` into the designed PDFs (cover, contents, part pages, framed screenshots).

**Needs:** Node 18+ and Google Chrome installed (the build drives your installed Chrome).

```bash
cd docs/user-guide/pdf-tools
npm install
npm run build            # both PDFs
npm run build:guide      # Taatom-User-Guide.pdf only
npm run build:community  # Taatom-Community-Connect-Events.pdf only
```

The PDFs are written next to the Markdown files. Each `.json` file sets the cover title, subtitle, cover screenshots and part introductions. The layout and styles are in `build-guide.js`.

**Markdown conventions the builder relies on**
- `# Part N · Title` starts a part (dark opener page). `# Appendix` starts the reference section.
- `## N. Title` starts a chapter on a new page.
- An image followed by an italic line becomes a framed figure with a numbered caption.
- ①–⑨ in the text become orange markers matching the screenshot callouts.
