# @llazyemail/template-runtime-display

## 1.2.2

### Patch Changes

- 968bfaa: Fix quality checks that matched the wrong property or attribute: `dark-mode-contrast` read `background-color` or `border-color` as the text `color`, `contrastRatio` kept the alpha digit of 4-digit `#rgba` colors, and the image and link rules counted `data-alt`, `data-width`, `data-height` and `data-href` as the real attributes, and the image rule missed uppercase attribute names such as `ALT`.
