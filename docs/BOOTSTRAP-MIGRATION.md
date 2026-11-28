# Bootstrap integration

ShelfSense keeps its custom CSS as the primary design layer. Bootstrap 5.3.8 is loaded once in `index.html`, before `css/shelfsense.css`, so ShelfSense styles can override Bootstrap where required.

No Bootstrap JavaScript modal system is used; application state remains controlled by ShelfSense JavaScript.
