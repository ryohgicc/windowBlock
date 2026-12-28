export default defineContentScript({
  matches: ['<all_urls>'],
  runAt: 'document_idle',
  main() {
    const initialValues = new WeakMap<Element, string>();

    const getTrackableElements = (): Element[] => [
      ...document.querySelectorAll(
        "input, textarea, select, [contenteditable=''], [contenteditable='true']",
      ),
    ];

    const getElementValue = (element: Element): string => {
      if (element instanceof HTMLInputElement) {
        if (element.type === 'checkbox' || element.type === 'radio') {
          return element.checked ? 'checked' : 'unchecked';
        }

        return element.value;
      }

      if (
        element instanceof HTMLTextAreaElement ||
        element instanceof HTMLSelectElement
      ) {
        return element.value;
      }

      return element.textContent || '';
    };

    const rememberElement = (element: Element) => {
      if (!initialValues.has(element)) {
        initialValues.set(element, getElementValue(element));
      }
    };

    const rememberInitialValues = () => {
      for (const element of getTrackableElements()) {
        rememberElement(element);
      }
    };

    const hasDirtyForm = (): boolean => {
      rememberInitialValues();

      return getTrackableElements().some(
        (element) => initialValues.get(element) !== getElementValue(element),
      );
    };

    rememberInitialValues();

    document.addEventListener('focusin', (event) => {
      if (event.target instanceof Element) rememberElement(event.target);
    });

    document.addEventListener('input', (event) => {
      if (event.target instanceof Element) rememberElement(event.target);
    });

    browser.runtime.onMessage.addListener((message) => {
      if (
        message &&
        typeof message === 'object' &&
        (message as { type?: unknown }).type === 'tabcat:has-dirty-form'
      ) {
        return { dirty: hasDirtyForm() };
      }

      return undefined;
    });
  },
});
