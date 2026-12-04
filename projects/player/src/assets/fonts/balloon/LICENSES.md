# Balloon Font Licenses

All font files committed in this folder are from [Google Fonts](https://fonts.google.com/).
Ten families are licensed under the **SIL Open Font License 1.1** (OFL), four
under the **Apache License 2.0**. Both permit redistribution and bundling with
software. Every font file states its copyright notice and its licence in its
own metadata (name table); the table repeats them as the files give them.

| Family | Files | License | Copyright notice |
|---|---|---|---|
| Anton | `Anton-Regular.*` | OFL 1.1 | Copyright 2020 The Anton Project Authors (https://github.com/googlefonts/AntonFont.git) |
| Architects Daughter | `ArchitectsDaughter-Regular.*` | OFL 1.1 | Copyright (c) 2010, Kimberly Geswein (kimberlygeswein.com) |
| Bangers | `Bangers-Regular.*` | OFL 1.1 | Copyright 2010 The Bangers Project Authors (https://github.com/googlefonts/bangers) |
| Caveat (Regular/Medium/SemiBold/Bold) | `Caveat-*.*` | OFL 1.1 | Copyright 2014 The Caveat Project Authors (https://github.com/googlefonts/caveat) |
| Comic Neue (6 variants) | `ComicNeue-*.*` | OFL 1.1 | Copyright 2014 The Comic Neue Project Authors (https://github.com/crozynski/comicneue) |
| Coming Soon | `ComingSoon-Regular.*` | Apache 2.0 | Copyright (c) 2010 by Open Window. All rights reserved. |
| Gloria Hallelujah | `GloriaHallelujah.*` | OFL 1.1 | Copyright (c) 2010, Kimberly Geswein (kimberlygeswein.com) |
| Luckiest Guy | `LuckiestGuy-Regular.*` | Apache 2.0 | Copyright (c) 2010 by Brian J. Bonislawsky DBA Astigmatic (AOETI). All rights reserved. Available under the Apache 2.0 licence. http://www.apache.org/licenses/LICENSE-2.0.html |
| Neucha | `Neucha.*` | OFL 1.1 | Copyright (c) 2005-2010 by Jovanny Lemonad. All rights reserved. |
| Patrick Hand | `PatrickHand-Regular.*` | OFL 1.1 | Copyright (c) 2012 Patrick Wagesreiter (mail@patrickwagesreiter.at) |
| Permanent Marker | `PermanentMarker-Regular.*` | Apache 2.0 | Copyright (c) 2010 by Font Diner, Inc. All rights reserved. |
| Reenie Beanie | `ReenieBeanie.*` | OFL 1.1 | Copyright (c) 2010 Typeco. All rights reserved. |
| Rock Salt | `RockSalt-Regular.*` | Apache 2.0 | Copyright (c) 2010 by Font Diner, Inc DBA Sideshow. All rights reserved. |
| Sigmar | `Sigmar-Regular.*` | OFL 1.1 | Copyright 2011 The Sigmar One Project Authors (https://github.com/googlefonts/sigmarone) |

License texts:

- **Apache License 2.0** (Coming Soon, Luckiest Guy, Permanent Marker, Rock Salt):
  [`LICENSE-Apache-2.0.txt`](LICENSE-Apache-2.0.txt) in this folder. The licence asks
  that a copy of it goes with every copy of the fonts: when you copy the font
  files somewhere else, copy that file along. None of the four comes with a
  `NOTICE` file.
- **SIL Open Font License 1.1** (the other ten families):
  https://openfontlicense.org/open-font-license-official-text/

## Deliberately NOT included

**Ames Pro** (`amespro-*`, by Purastik Graphics) is a **commercial** font and
is not part of this MIT-licensed package (the files are gitignored). Host
applications that use it must license it (web-font license) from https://www.fontspring.com/fonts/purastik-graphics/ames-pro and provide
their own `@font-face` declarations for `'Ames Italic'`, `'Ames Bold Italic'`
and `'Ames Regular'`. The player's default font stack falls back to Comic Neue
when Ames is unavailable.
