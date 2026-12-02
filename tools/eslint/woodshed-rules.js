// #169 (docs/UMBAUPLAN-TAURI.md, R-A4): ESLint rule «woodshed/no-ui-text»: texts of the user interface never stand in
// the code but come from @woodshed/i18n. Flags text that reaches the screen: text nodes and the attributes title,
// placeholder, alt and aria-label with literal text in Svelte templates, and string literals assigned to textContent,
// innerText, innerHTML, title, placeholder or ariaLabel. «Text» is anything with a letter; numbers, symbols and
// whitespace are fine.

const TEXT_PROPERTIES = new Set(['textContent', 'innerText', 'innerHTML', 'title', 'placeholder', 'ariaLabel']);
const TEXT_ATTRIBUTES = new Set(['title', 'placeholder', 'alt', 'aria-label']);
const hasLetter = (s) => /\p{L}/u.test(s);

const noUiText = {
  meta: {
    type: 'problem',
    docs: { description: 'texts of the user interface come from @woodshed/i18n (R-A4)' },
    messages: { text: 'R-A4: UI text «{{text}}» in the code; use a message of @woodshed/i18n.' },
    schema: [],
  },
  create(context) {
    const report = (node, text) =>
      context.report({ node, messageId: 'text', data: { text: text.trim().slice(0, 40) } });
    return {
      SvelteText(node) {
        // the contents of <style> and <script> are code, not text on the screen
        if (node.parent?.type === 'SvelteStyleElement' || node.parent?.type === 'SvelteScriptElement') return;
        if (hasLetter(node.value)) report(node, node.value);
      },
      SvelteAttribute(node) {
        if (!TEXT_ATTRIBUTES.has(node.key?.name)) return;
        for (const v of node.value ?? []) {
          if (v.type === 'SvelteLiteral' && hasLetter(v.value)) report(v, v.value);
        }
      },
      AssignmentExpression(node) {
        const left = node.left;
        if (left.type !== 'MemberExpression' || left.computed || !TEXT_PROPERTIES.has(left.property.name)) return;
        const right = node.right;
        if (right.type === 'Literal' && typeof right.value === 'string' && hasLetter(right.value)) {
          report(right, right.value);
        } else if (right.type === 'TemplateLiteral' && right.quasis.some((q) => hasLetter(q.value.cooked ?? ''))) {
          report(right, right.quasis.map((q) => q.value.cooked).join('…'));
        }
      },
    };
  },
};

export default { meta: { name: 'woodshed' }, rules: { 'no-ui-text': noUiText } };
