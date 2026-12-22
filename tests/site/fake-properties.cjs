const TEXT_PROPERTIES = { className: "class", id: "id", title: "title", href: "href", src: "src", alt: "alt", type: "type", name: "name", rel: "rel", target: "target", placeholder: "placeholder", dateTime: "datetime", maxLength: "maxlength", tabIndex: "tabindex", width: "width", height: "height" };

function addProperties(prototype) {
  for (const [property, attribute] of Object.entries(TEXT_PROPERTIES)) {
    Object.defineProperty(prototype, property, {
      get() { return this.getAttribute(attribute) ?? ""; },
      set(value) { this.setAttribute(attribute, value); },
    });
  }
  for (const property of ["hidden", "disabled", "open"]) {
    Object.defineProperty(prototype, property, {
      get() { return this.hasAttribute(property); },
      set(on) { on ? this.setAttribute(property, "") : this.removeAttribute(property); },
    });
  }
}

module.exports = { addProperties };
