# Boobook licence

Copyright (c) 2026 the Boobook author. All rights reserved.

Boobook's code is published so that you can read it, run it and change it for yourself. It is **not** open-source software: you get only the permissions set out below.

## What you may do

You may:

1. download Boobook and run it for **your own personal use**, on your own computer or on a server you rent or control;
2. connect it to **your own** broker account and **your own** AI key;
3. change your own copy to suit yourself.

## What you may not do

Without the author's written permission, you may not:

1. share, publish, upload, sell, rent or sub-license Boobook or any part of it, changed or unchanged;
2. pass on your own copies of it (point people to the official page instead, so they get the current version and these terms);
3. offer Boobook, or anything built from it, to other people as a product or a hosted service;
4. remove or change this licence, the disclaimer, or the credits to other people's software.

## Other people's software

Boobook includes or depends on software written by others, which stays under its own licences. These include TradingView Lightweight Charts (Apache License 2.0), React (MIT License), three.js (MIT License) and ws (MIT License). The three fonts in `web/src/fonts`, Inter (Copyright 2020 The Inter Project Authors), Cascadia Code (Copyright 2019 Microsoft Corporation) and IBM Plex Sans Condensed (Copyright 2017 IBM Corp.), are under the SIL Open Font License 1.1; their licence texts are beside them. Their licence texts are in each package's folder inside `node_modules` after installation. The on-screen credit and link for Lightweight Charts at the bottom of Settings must stay.

## No warranty

Boobook is provided "as is", without warranty of any kind, express or implied, including but not limited to warranties of merchantability, fitness for a particular purpose, accuracy and non-infringement. To the fullest extent the law allows, the author is not liable for any claim, loss or damage, including trading losses, lost profits or lost data, arising from the use of Boobook or the inability to use it. Nothing in this licence excludes rights that cannot be excluded by law, including under the Australian Consumer Law.

## Ending

Your permission ends automatically if you break these terms, or when the author withdraws your access. When it ends you must stop using Boobook and delete your copies. Your own data and keys remain yours.

See also **DISCLAIMER.md**.

## Credits for other people's work

**Trend line search.** The way Boobook finds automatic trend lines follows the method of pytrendline
(https://github.com/ednunezg/pytrendline), rewritten in TypeScript for Boobook. pytrendline is under the MIT licence:

> MIT License. Copyright (c) 2020 Eduardo Nunez.
> Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
> documentation files (the "Software"), to deal in the Software without restriction, including without limitation the
> rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit
> persons to whom the Software is furnished to do so, subject to the following conditions: The above copyright notice
> and this permission notice shall be included in all copies or substantial portions of the Software.
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE
> WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
> COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
> OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

**Indicator maths.** The indicators whose add-on files start with `ts-` are calculated by the trading-signals library
(https://github.com/bennycode/trading-signals), used unchanged as an npm package. trading-signals is under the MIT
licence: Copyright (c) 2020 Benny Neugebauer. The MIT permission and warranty text quoted above applies to it in the
same words.
