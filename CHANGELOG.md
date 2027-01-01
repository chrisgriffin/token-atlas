# Changelog

All notable changes to Token Atlas are documented here.

## [1.2.5](https://github.com/chrisgriffin/token-atlas/compare/v1.2.4...v1.2.5) (2027-01-01)

### Bug Fixes

* **deps:** raise the glob and minimatch pins past their new advisories ([56b7450](https://github.com/chrisgriffin/token-atlas/commit/56b7450238d66ad2e869b16f78bb50a2a727fdfa))

## [1.2.4](https://github.com/chrisgriffin/token-atlas/compare/v1.2.3...v1.2.4) (2026-12-29)

### Documentation

* name no private repo on the lines the reformat touches ([b372ce8](https://github.com/chrisgriffin/token-atlas/commit/b372ce87f29c1b0fdc67afb441e22201776f5b4c))
* **spec:** the shared configs from npm ([a7d3537](https://github.com/chrisgriffin/token-atlas/commit/a7d353766f0c2292a36cc95048695bc58fad7dad))
* **spec:** tick the shared-configs tasks ([a0d7fe9](https://github.com/chrisgriffin/token-atlas/commit/a0d7fe9e3f58b676fdbd8dc651068718703f8259))

### Build System

* install the shared configs from npm as @chrisgriffinio/config ([e8b2072](https://github.com/chrisgriffin/token-atlas/commit/e8b20720d6e7dfb5b149cf04f321d99dbf0c6cb0))

## [1.2.3](https://github.com/chrisgriffin/token-atlas/compare/v1.2.2...v1.2.3) (2026-12-28)

### Bug Fixes

* **color:** build no color without exactly three channels ([#276](https://github.com/chrisgriffin/token-atlas/issues/276)) ([d75f04d](https://github.com/chrisgriffin/token-atlas/commit/d75f04db9b7ca1707cba996fab7442d695fc2489))
* **color:** read a missing channel in color text as 0 ([#275](https://github.com/chrisgriffin/token-atlas/issues/275)) ([6d7431f](https://github.com/chrisgriffin/token-atlas/commit/6d7431fde7b52d824523e440370e55433deff6f9))
* **color:** read an infinite component as 0, not as a NaN hex ([#259](https://github.com/chrisgriffin/token-atlas/issues/259)) ([44c0663](https://github.com/chrisgriffin/token-atlas/commit/44c06630087fc4325849156545417df1d20859f0))
* **color:** read only a channel written none as 0, and unwrap the rest ([#275](https://github.com/chrisgriffin/token-atlas/issues/275)) ([2b390ee](https://github.com/chrisgriffin/token-atlas/commit/2b390eea3b378f30887e5341d3aecd91c9943c05))
* **color:** read only a channel written none as 0, not a typo ([#275](https://github.com/chrisgriffin/token-atlas/issues/275)) ([c979877](https://github.com/chrisgriffin/token-atlas/commit/c979877b665b76776e198896672219ca3993a319))
* **color:** write a real hex for a color with a none component ([#259](https://github.com/chrisgriffin/token-atlas/issues/259)) ([1e43c57](https://github.com/chrisgriffin/token-atlas/commit/1e43c577cd803c4bd7779c5834e7f6fc258513f8))
* **editor:** a cell typed back writes only to undo its own edit ([#245](https://github.com/chrisgriffin/token-atlas/issues/245)) ([42c9dc2](https://github.com/chrisgriffin/token-atlas/commit/42c9dc23ee2ebd3fdd99b1a39384a4f7ae8592e7))
* **editor:** a group type removed on its way no longer types its tokens ([#237](https://github.com/chrisgriffin/token-atlas/issues/237)) ([c34b8fb](https://github.com/chrisgriffin/token-atlas/commit/c34b8fb7e16960b5e1937147ab63f20c0c6c003d))
* **editor:** agree on a typed value's type while its group's changes ([#277](https://github.com/chrisgriffin/token-atlas/issues/277), [#278](https://github.com/chrisgriffin/token-atlas/issues/278)) ([83d2239](https://github.com/chrisgriffin/token-atlas/commit/83d2239a39ce13304f0ba316f22b362f4d476a11))
* **editor:** build a table edit and a bulk type on the edits on their way ([#237](https://github.com/chrisgriffin/token-atlas/issues/237)) ([ce3cd61](https://github.com/chrisgriffin/token-atlas/commit/ce3cd6192268a755f65d395412d162244de184d7))
* **editor:** build an edit in a mode on one on its way beneath it ([#254](https://github.com/chrisgriffin/token-atlas/issues/254)) ([fd00204](https://github.com/chrisgriffin/token-atlas/commit/fd002042add8e562b6c9e94109188f61d84b0b54))
* **editor:** build the panel's color edits from the text, unrounded ([#263](https://github.com/chrisgriffin/token-atlas/issues/263)) ([ebc4810](https://github.com/chrisgriffin/token-atlas/commit/ebc481036a70aaf52ef555d4d6bbdb027abb54ba))
* **editor:** keep a color's alpha in the table as in the panel ([#244](https://github.com/chrisgriffin/token-atlas/issues/244)) ([230f823](https://github.com/chrisgriffin/token-atlas/commit/230f8232eb9396e6301ffffe143e2d67214a4908))
* **editor:** keep a token's type in a value typed over a reference ([#277](https://github.com/chrisgriffin/token-atlas/issues/277)) ([ca502c1](https://github.com/chrisgriffin/token-atlas/commit/ca502c150cdb1199db90e163663b36acb669bcd9))
* **editor:** keep a token's type in the first value a mode gets ([#258](https://github.com/chrisgriffin/token-atlas/issues/258)) ([eb393ba](https://github.com/chrisgriffin/token-atlas/commit/eb393ba32203f867ad09b4fd35433c394312ab8f))
* **editor:** keep or write alpha the same way in every hex box ([#238](https://github.com/chrisgriffin/token-atlas/issues/238)) ([feacf5f](https://github.com/chrisgriffin/token-atlas/commit/feacf5f65140aebc71caa0bc9c2f06622108ee9f))
* **editor:** keep the editor in step after a refused rename or mode ([#228](https://github.com/chrisgriffin/token-atlas/issues/228)) ([0022fec](https://github.com/chrisgriffin/token-atlas/commit/0022fec8e3a8e004ae7f807374878adc1e039b5c))
* **editor:** leave a color with a referenced channel as it is ([#279](https://github.com/chrisgriffin/token-atlas/issues/279)) ([8a7f4f3](https://github.com/chrisgriffin/token-atlas/commit/8a7f4f332ac76dffc92857c4c589903793073312))
* **editor:** make a table cell go by the edits on their way ([#245](https://github.com/chrisgriffin/token-atlas/issues/245)) ([85e45a3](https://github.com/chrisgriffin/token-atlas/commit/85e45a3a486eb42a8facbe4e5b20f1b1e4173dc5))
* **editor:** never write a mode's value into an installed package ([#272](https://github.com/chrisgriffin/token-atlas/issues/272)) ([78158a8](https://github.com/chrisgriffin/token-atlas/commit/78158a891f06bd411bd70c3da963e2a52b583d7c))
* **editor:** one type order for a mode cell, from the file that holds it ([#278](https://github.com/chrisgriffin/token-atlas/issues/278)) ([8959bab](https://github.com/chrisgriffin/token-atlas/commit/8959bab53176329649a9bb2c0acce233a2e1f681))
* **editor:** read a typed value by the type it is written with ([#277](https://github.com/chrisgriffin/token-atlas/issues/277), [#278](https://github.com/chrisgriffin/token-atlas/issues/278)) ([0cd4ad6](https://github.com/chrisgriffin/token-atlas/commit/0cd4ad6b323c1ae1170f0e828553abde5af315c4))
* **editor:** repair a color whose alpha is not a number from every control ([#252](https://github.com/chrisgriffin/token-atlas/issues/252)) ([0d81c80](https://github.com/chrisgriffin/token-atlas/commit/0d81c8094d749eb45dc191eadd68c332a24fa996))
* **editor:** show a field's value again when what was typed is not used ([#230](https://github.com/chrisgriffin/token-atlas/issues/230)) ([5d6e6a8](https://github.com/chrisgriffin/token-atlas/commit/5d6e6a86c580fa7b633e3df0b905c8d576ca6d73))
* **editor:** show a table edit and a new type in the open panel at once ([#231](https://github.com/chrisgriffin/token-atlas/issues/231)) ([30ad674](https://github.com/chrisgriffin/token-atlas/commit/30ad674ae8fef723f551fe3d3cc4327b7b0ca4ee))
* **editor:** show the hex of a color whose alpha is not a number ([#260](https://github.com/chrisgriffin/token-atlas/issues/260)) ([d3b87aa](https://github.com/chrisgriffin/token-atlas/commit/d3b87aabd3ee9c5450fab8d2598fc429f2345d4e))
* **editor:** start a new type from the edits on their way ([#231](https://github.com/chrisgriffin/token-atlas/issues/231)) ([a3380ca](https://github.com/chrisgriffin/token-atlas/commit/a3380ca7f855c2488062a7d0fe7f675835fa5a50))
* **editor:** stay open when a mode's file will not open ([#264](https://github.com/chrisgriffin/token-atlas/issues/264)) ([82125a7](https://github.com/chrisgriffin/token-atlas/commit/82125a78191b69fd0cd62c67b0dc95ff00c21488))
* **editor:** take a mode's first value's type from another mode ([#278](https://github.com/chrisgriffin/token-atlas/issues/278)) ([8e974b9](https://github.com/chrisgriffin/token-atlas/commit/8e974b905cff3a2c994c49102b0ba87bb21f6a53))
* **editor:** write alpha digits typed in a color's hex box ([#229](https://github.com/chrisgriffin/token-atlas/issues/229)) ([1506b3c](https://github.com/chrisgriffin/token-atlas/commit/1506b3c8ae18a338b2ac5cec3fbf09e629fe25d2))
* **editor:** write black typed over a color no hex can show ([#279](https://github.com/chrisgriffin/token-atlas/issues/279)) ([bbaafdd](https://github.com/chrisgriffin/token-atlas/commit/bbaafdd347697f859dad438c5683664bb2e6c580))
* **editor:** write color text in its own space from every control ([#263](https://github.com/chrisgriffin/token-atlas/issues/263)) ([fcf3c69](https://github.com/chrisgriffin/token-atlas/commit/fcf3c69cdde1730fbccfff2ce59168e4f438481f))
* **host:** follow a rename that lands just as a token set is chosen ([#253](https://github.com/chrisgriffin/token-atlas/issues/253)) ([3bf93b7](https://github.com/chrisgriffin/token-atlas/commit/3bf93b77dbd84e400991ccffc684dfd37a06febe))
* **host:** give a renamed file its new name at once in the active set ([#280](https://github.com/chrisgriffin/token-atlas/issues/280)) ([d2ce280](https://github.com/chrisgriffin/token-atlas/commit/d2ce2809296a54904177d70094e72b73cf08db42))
* **host:** keep a renamed file ticked in the active set's file list ([#261](https://github.com/chrisgriffin/token-atlas/issues/261)) ([30b8a80](https://github.com/chrisgriffin/token-atlas/commit/30b8a8036ade19eb794e2f4f7ab9a4687546af9f))
* **host:** leave a resolution's sources unrenamed in the file list ([#261](https://github.com/chrisgriffin/token-atlas/issues/261)) ([39587f0](https://github.com/chrisgriffin/token-atlas/commit/39587f03c5f446945f44caa3219c56ed3bb8b2d5))
* **host:** make a mode or token set active only once it is saved ([#239](https://github.com/chrisgriffin/token-atlas/issues/239)) ([f15bab9](https://github.com/chrisgriffin/token-atlas/commit/f15bab99b4167f786f4f979abee4ff368969cd7f))
* **host:** name a choice by the renames its scan already holds ([#247](https://github.com/chrisgriffin/token-atlas/issues/247)) ([23d9a05](https://github.com/chrisgriffin/token-atlas/commit/23d9a05b62de6202b98cd00511f1e15f569a08bd))
* **host:** rescan when a listed but unread file is renamed ([#253](https://github.com/chrisgriffin/token-atlas/issues/253)) ([8fb5133](https://github.com/chrisgriffin/token-atlas/commit/8fb513310b09f4f7259a9d662f91fd56ff015e54))
* **host:** say when a renamed file's place in the set is not saved ([#246](https://github.com/chrisgriffin/token-atlas/issues/246)) ([d804471](https://github.com/chrisgriffin/token-atlas/commit/d80447195c8ef768448b70a7d8d09745fd6b3010))
* **host:** scan the workspace once for a rename ([#262](https://github.com/chrisgriffin/token-atlas/issues/262)) ([2b21faf](https://github.com/chrisgriffin/token-atlas/commit/2b21faf01e9306947ce2eb0f02f357ffe919fac0))
* **host:** work out a mode or token set when its turn to be saved comes ([#247](https://github.com/chrisgriffin/token-atlas/issues/247)) ([e6b53c7](https://github.com/chrisgriffin/token-atlas/commit/e6b53c739b75a0139d80c07569fb82b60f96f56f))

## [1.2.2](https://github.com/chrisgriffin/token-atlas/compare/v1.2.1...v1.2.2) (2026-12-27)

### Bug Fixes

* **completion:** know an alias's type when a mode writes its value ([#202](https://github.com/chrisgriffin/token-atlas/issues/202)) ([dacec8e](https://github.com/chrisgriffin/token-atlas/commit/dacec8ee7b6ff93f046b245f355e680f8fd4e333))
* **completion:** offer no curly reference inside a $ref ([#200](https://github.com/chrisgriffin/token-atlas/issues/200)) ([704dda4](https://github.com/chrisgriffin/token-atlas/commit/704dda49b4802833b14003b6e67f32750def4fe6))
* **completion:** offer no reference where a value cannot hold one ([#202](https://github.com/chrisgriffin/token-atlas/issues/202)) ([a6cca97](https://github.com/chrisgriffin/token-atlas/commit/a6cca97a817c7fb8fb009f61e4a44ad1bfd8e2e7))
* **deprecation:** keep the typed reason on an untouched replacement list ([#214](https://github.com/chrisgriffin/token-atlas/issues/214)) ([1ed9f96](https://github.com/chrisgriffin/token-atlas/commit/1ed9f9661d6e1f830326de3190102dfd7cc62fba))
* **deprecation:** remove and write a replacement exactly as picked ([#210](https://github.com/chrisgriffin/token-atlas/issues/210)) ([111e902](https://github.com/chrisgriffin/token-atlas/commit/111e902029b39c7387a3dcfafdd9f4a3abcd8495))
* **editor:** count no hex edit of a color no hex can show ([#222](https://github.com/chrisgriffin/token-atlas/issues/222)) ([0297bc6](https://github.com/chrisgriffin/token-atlas/commit/0297bc64954a79e6c3905120b598882b2c184b6d))
* **editor:** count no pause that leaves a field's value as it was ([#222](https://github.com/chrisgriffin/token-atlas/issues/222)) ([a2e26a0](https://github.com/chrisgriffin/token-atlas/commit/a2e26a06288d3142a04d9f37072a092033081815))
* **editor:** count only real writes as waiting for an answer ([#218](https://github.com/chrisgriffin/token-atlas/issues/218)) ([c1b8460](https://github.com/chrisgriffin/token-atlas/commit/c1b8460bb7b79b44263be2d1e48199b83c025063))
* **editor:** drop a reason that was undone before the panel updated ([#207](https://github.com/chrisgriffin/token-atlas/issues/207)) ([f21e38e](https://github.com/chrisgriffin/token-atlas/commit/f21e38e79659c6babd619aa55545596717a6de0f))
* **editor:** keep a reason on its way when the panel leaves its token ([#217](https://github.com/chrisgriffin/token-atlas/issues/217)) ([ac25a59](https://github.com/chrisgriffin/token-atlas/commit/ac25a59063a71767a1ed73f326349bf2f5c6b42a))
* **editor:** keep a replacement picked with no reason on its way ([#217](https://github.com/chrisgriffin/token-atlas/issues/217)) ([4e5546d](https://github.com/chrisgriffin/token-atlas/commit/4e5546d38874eeeb9eff67f8148a094782386102))
* **editor:** keep a write that is still on its way in the reason box ([#207](https://github.com/chrisgriffin/token-atlas/issues/207)) ([5273352](https://github.com/chrisgriffin/token-atlas/commit/52733528e246b794b0a974386fd6cc6568e3f539))
* **editor:** keep an edit on its way to the file in the panel ([#224](https://github.com/chrisgriffin/token-atlas/issues/224)) ([e2e5fbd](https://github.com/chrisgriffin/token-atlas/commit/e2e5fbdc97ac78beca597dae927229a1c7e80554))
* **editor:** keep text taken back after a write ([#218](https://github.com/chrisgriffin/token-atlas/issues/218)) ([fc2d814](https://github.com/chrisgriffin/token-atlas/commit/fc2d8143484e6955de81955e3498105ece329aba))
* **editor:** keep text typed right after a replacement is picked ([#206](https://github.com/chrisgriffin/token-atlas/issues/206)) ([550a7c2](https://github.com/chrisgriffin/token-atlas/commit/550a7c216e4d0a690266d10fc0778d5d79d91bc8))
* **editor:** keep the deprecation reason box in step with the file ([#203](https://github.com/chrisgriffin/token-atlas/issues/203)) ([bd99de8](https://github.com/chrisgriffin/token-atlas/commit/bd99de8d9efa00d4807ce089f3424afe06bb8fe4))
* **editor:** let the last reason stored answer every write before it ([#203](https://github.com/chrisgriffin/token-atlas/issues/203)) ([cdbe213](https://github.com/chrisgriffin/token-atlas/commit/cdbe213f9af5bda6e0f877a70930df77a715821a))
* **editor:** put a field's draft back on each model the host sends ([#223](https://github.com/chrisgriffin/token-atlas/issues/223)) ([53ad167](https://github.com/chrisgriffin/token-atlas/commit/53ad167db25106ef940789834bc4b8e95b2c04a8))
* **editor:** put a paused commit's refused draft back when typing ends ([#223](https://github.com/chrisgriffin/token-atlas/issues/223)) ([91aad1a](https://github.com/chrisgriffin/token-atlas/commit/91aad1a66acc6e5957461d37e5213f687e36d57c))
* **editor:** stay in step with an edit VS Code does not make ([#223](https://github.com/chrisgriffin/token-atlas/issues/223)) ([a135bad](https://github.com/chrisgriffin/token-atlas/commit/a135bad3666b935d0ac959123a79cc1591c44742))
* **editor:** tell the panel of a reason VS Code refused ([#216](https://github.com/chrisgriffin/token-atlas/issues/216)) ([116d34d](https://github.com/chrisgriffin/token-atlas/commit/116d34d73cdb90a195d2cf4eb18d71204ba58ec8))
* **editor:** unlink part of an edited value to its own value ([#224](https://github.com/chrisgriffin/token-atlas/issues/224)) ([b70d1a9](https://github.com/chrisgriffin/token-atlas/commit/b70d1a91459e5969b63e8ef62aeae365a243377a))
* keep the reason box through in-flight echoes and drop a stale draft ([d6a95da](https://github.com/chrisgriffin/token-atlas/commit/d6a95da1332a880f7d431d481812c4d34013e805))
* **release:** guard the publish by the release job alone, and say what can still sign in ([#196](https://github.com/chrisgriffin/token-atlas/issues/196)) ([c7f4893](https://github.com/chrisgriffin/token-atlas/commit/c7f489328175434543d9675b623c6e4a34228aca))
* **release:** publish from this repo's own job, so the Marketplace accepts the sign-in ([#196](https://github.com/chrisgriffin/token-atlas/issues/196)) ([0e78ad9](https://github.com/chrisgriffin/token-atlas/commit/0e78ad9b5d929ab9f5cba6d150b5e6769cda6ee6))
* **rename:** write the new name in a deprecation reason as typed ([#212](https://github.com/chrisgriffin/token-atlas/issues/212)) ([9af02ee](https://github.com/chrisgriffin/token-atlas/commit/9af02eee65092060f656adf030f081b74582a4a6))
* write a deprecation reason typed in the panel when Escape closes it ([efb371b](https://github.com/chrisgriffin/token-atlas/commit/efb371bae3f365b672e6db088a76e74112b6aac6))

### Documentation

* write down the decisions behind the editor and language features ([c23762b](https://github.com/chrisgriffin/token-atlas/commit/c23762b5c479517a6571776b15b8ee42c77ec24a))

## [1.2.1](https://github.com/chrisgriffin/token-atlas/compare/v1.2.0...v1.2.1) (2026-12-26)

### Bug Fixes

* a key that takes a control away does not press the next one ([3c9f069](https://github.com/chrisgriffin/token-atlas/commit/3c9f0695088e77d97b640f95373f2a25d7f25385))
* go on from the row the alias picker was opened on ([81631f1](https://github.com/chrisgriffin/token-atlas/commit/81631f1c065afd5d085ef2eb2663a8767e284040))
* hand the keys back after Deprecate instead and a vanished panel ([52a8431](https://github.com/chrisgriffin/token-atlas/commit/52a84310af0e259cf9900c73eef4a0453506c543))
* keep focus when any control that has it goes away or is disabled ([1515177](https://github.com/chrisgriffin/token-atlas/commit/1515177be2b83a49126743a92a0a62e8b041a347))
* keep focus where it belongs around a rename and a system dialog ([cfa08f0](https://github.com/chrisgriffin/token-atlas/commit/cfa08f0b380a1c7ab5f1de5be6b18d6ad0a3ebaf))
* keep the arrow keys working in the table after a prompt or a closed panel ([69a783f](https://github.com/chrisgriffin/token-atlas/commit/69a783f752289fa2bb8e864d78a89050192af7e7))
* keep the keyboard's place after the alias picker, a breadcrumb or a deleted row ([7df70a8](https://github.com/chrisgriffin/token-atlas/commit/7df70a8a209a89388f4506aee5fac75b339506dc))
* leave focus where a reason box left it after Deprecate instead ([53df43f](https://github.com/chrisgriffin/token-atlas/commit/53df43fd22e24909258cee0284b0a9b735c492ce))

### Documentation

* **release:** say what each Marketplace failure leaves to do ([#182](https://github.com/chrisgriffin/token-atlas/issues/182)) ([0fa4ffc](https://github.com/chrisgriffin/token-atlas/commit/0fa4ffc1f196cebcc80076351296d89539f02897))
* **release:** the Marketplace publishes by trusted publishing, stored token as fallback ([#182](https://github.com/chrisgriffin/token-atlas/issues/182)) ([23683a0](https://github.com/chrisgriffin/token-atlas/commit/23683a0b84d9fca9073e66ba06f4fa74d08bac9a))
* say why in words, not by a retired spec's number ([0b5dec6](https://github.com/chrisgriffin/token-atlas/commit/0b5dec669cf36cb8a4bfd4f9f890922575125b86))
* **spec:** Marketplace trusted publishing docs ([#182](https://github.com/chrisgriffin/token-atlas/issues/182)) ([724e635](https://github.com/chrisgriffin/token-atlas/commit/724e6358662832f9ceab9701a2a3849dad428e14))

## [1.2.0](https://github.com/chrisgriffin/token-atlas/compare/v1.1.2...v1.2.0) (2026-12-25)

### Features

* a first-run guide that works on a practice token file ([ddcbdd8](https://github.com/chrisgriffin/token-atlas/commit/ddcbdd87c6fb29f3f05f93cd9abf35e721e9544b))
* change several rows of the table in one step ([6142ed2](https://github.com/chrisgriffin/token-atlas/commit/6142ed21ce04b42864ff90d74bf71af7369596d1))
* draw only the rows on screen in the visual editor ([c3ed9d9](https://github.com/chrisgriffin/token-atlas/commit/c3ed9d9e431a0b13a1afb6fa34831eedd8271e64))
* keep the Name column in view while the table scrolls sideways ([4f811b3](https://github.com/chrisgriffin/token-atlas/commit/4f811b3a224f33534dd26eba0abf4fdcc308c4fe))
* list the extension as Token Atlas: Design Tokens ([55129f4](https://github.com/chrisgriffin/token-atlas/commit/55129f4c9058ca8193e81f197b0418788a0138e6))
* list the extension as Token Atlas: Visual Design Token Editor ([0d445dd](https://github.com/chrisgriffin/token-atlas/commit/0d445ddbbf737cb880b4ac5947a2a6aa87586c83))
* rename a token from the command line, on the code F2 runs ([4160de3](https://github.com/chrisgriffin/token-atlas/commit/4160de3efe61d8ebcd6f2f8411a1110417168661))
* resolve tokens from npm packages, and read exported names in HTML, Vue, Svelte and Astro ([037082e](https://github.com/chrisgriffin/token-atlas/commit/037082e7588a40825ed95bc0d72b8a676ab57f3d))
* show every theme's value in the hover and as table columns ([fbc077c](https://github.com/chrisgriffin/token-atlas/commit/fbc077ca279ef5ecc34c5b9e5650f04fa9fed1a6))

### Bug Fixes

* a per-mode alias is stuck only when the alias itself does not resolve ([ebd0264](https://github.com/chrisgriffin/token-atlas/commit/ebd026455b83fc5a6b50a895eccd716036692250))
* a resolver's themes reach an installed package's tokens ([bfc5c05](https://github.com/chrisgriffin/token-atlas/commit/bfc5c05c220c1ed902d58f93633d67d2d5bc4022))
* check contrast pairs and color ramps in every theme ([f616b63](https://github.com/chrisgriffin/token-atlas/commit/f616b63c23b34634a2cb459f267b0f56e843238e))
* check each step off when it is done, and never open over the guide ([27fbdfe](https://github.com/chrisgriffin/token-atlas/commit/27fbdfe33cc8e88f74293d1dd34f36699866b357))
* compare a resolver source with the names in its own folder ([6d3acf7](https://github.com/chrisgriffin/token-atlas/commit/6d3acf70bd37c1da0b5dafdadb626113e949e01e))
* completion shows the value a reference has in this file ([2973175](https://github.com/chrisgriffin/token-atlas/commit/2973175f2ae55458c5cbfd29dcdb664ea14f0f55))
* drop a tier only when a shipped tier builds on it ([69f50c0](https://github.com/chrisgriffin/token-atlas/commit/69f50c06eae1d4621be4f3b11c9dcf99deebdc1b))
* judge each side of a pair in the theme the other is in ([53cdd49](https://github.com/chrisgriffin/token-atlas/commit/53cdd49f7e124c6343ac4d5f7b46d8c81cdb0c77))
* keep a reason written while the bulk deprecate prompts are open ([22c72cb](https://github.com/chrisgriffin/token-atlas/commit/22c72cb25f19777c1a78e17cf88e49befc447ef7))
* keep a run over inherited rows, and change 2,000 rows without a wait ([a4833f0](https://github.com/chrisgriffin/token-atlas/commit/a4833f0d5f7f3a585124a967c4762ad81ba33732))
* keep the example copy out of the workspace whichever folder holds it ([52ea76a](https://github.com/chrisgriffin/token-atlas/commit/52ea76a6219097f30ef9eb16639cead649373d71))
* keep the focus ring, the panel and the scroll position right beside pinned names ([f960df6](https://github.com/chrisgriffin/token-atlas/commit/f960df62f591c662c7bb16aa583f09ff7a4fed18))
* keep the rename out of every install, and look for packages in one walk the folder's exclude bounds ([a4e704a](https://github.com/chrisgriffin/token-atlas/commit/a4e704a11d3b42989fb4651ee730d342738b9337))
* let --file pick one resolver with --all, read it from where the command runs, and take an empty settings file ([af6c1e5](https://github.com/chrisgriffin/token-atlas/commit/af6c1e5c6e3150badc2bf36a3c6839431937373f))
* lint an unlisted file's own tokens first, and a lone agreeing context ([65cbb4c](https://github.com/chrisgriffin/token-atlas/commit/65cbb4c01fd00c01e14035261ebbe0032f55dbb7))
* notice an install in any folder Node looks in, and read a package as its project does ([7d3e00f](https://github.com/chrisgriffin/token-atlas/commit/7d3e00fc8bedc2e2ca8af652f8f01969e0d44cbb))
* read an empty settings file without a const enum, and hold the read-only test to the file's mode ([88eaccd](https://github.com/chrisgriffin/token-atlas/commit/88eaccd9a3fcc348111de54d82dfcdb9d0ccfeff))
* read every theme where the file, the scope and the editor say it is ([80f11a4](https://github.com/chrisgriffin/token-atlas/commit/80f11a47fe573d30d79bee88ecd871c6503712c8))
* read files saved with a byte order mark, and catch names in another letter case ([6afeaa3](https://github.com/chrisgriffin/token-atlas/commit/6afeaa306b90a176a6a093522c2d0d6aa34093d4))
* read references in per-mode values ([0efe261](https://github.com/chrisgriffin/token-atlas/commit/0efe26113c9242b910ea52979a7920426596cd61))
* **release:** publish to Open VSX by trusted publishing only ([4acd49b](https://github.com/chrisgriffin/token-atlas/commit/4acd49bde481a1e5289c848805b1e649b017b28e))
* resize Name from its clamped width when the view is too narrow for the floor ([2bb626d](https://github.com/chrisgriffin/token-atlas/commit/2bb626d4806896dae4cda8110a886cbea65630e5))
* resolve inherited and cross-file tokens in their own scope ([4ea9d4f](https://github.com/chrisgriffin/token-atlas/commit/4ea9d4fb60c121a75a67125b4b34cf13471f4627))
* resolve tokens across files in the workspace index ([4508c9e](https://github.com/chrisgriffin/token-atlas/commit/4508c9eed4db60c3bcf627095e7081cf0ce32a8c))

### Documentation

* **editor:** say a lower mode's edit reaches the modes built on it ([c4f6863](https://github.com/chrisgriffin/token-atlas/commit/c4f68638a51154793cd8fc4eb393531110bf8191))
* keep CLAUDE.md's lines under the length CI allows ([0df2cd3](https://github.com/chrisgriffin/token-atlas/commit/0df2cd33db471a67332cccc6cfae05870cafd3da))
* say an edit changes one mode, wherever its value lives ([9f8b549](https://github.com/chrisgriffin/token-atlas/commit/9f8b54946bed7959bf41c0e91c12f965b3432209))
* **spec:** a command renames a token outside the editor ([e687370](https://github.com/chrisgriffin/token-atlas/commit/e687370fcc88eb2f7cd22e86d98df3cd7341000e))
* **spec:** a first-run guide ([3da168a](https://github.com/chrisgriffin/token-atlas/commit/3da168a8a92d45fb1026dab58729cbd1c066b98f))
* **spec:** bulk edit in the table ([5fb600b](https://github.com/chrisgriffin/token-atlas/commit/5fb600b3d17089f4e501bde712b55c722ce93217))
* **spec:** draw only the rows on screen ([820e19e](https://github.com/chrisgriffin/token-atlas/commit/820e19e4a04d3fb7a070da9a5b7bb03f2ea73829))
* **spec:** every theme's value at once ([7de8e77](https://github.com/chrisgriffin/token-atlas/commit/7de8e77fa8961551b610c9b927516ecc6abe0249))
* **spec:** keep the Name column in view while the table scrolls sideways ([037f7c7](https://github.com/chrisgriffin/token-atlas/commit/037f7c7641e9798440d05b66f251c421f47a9694))
* **spec:** list the extension as Token Atlas: Design Tokens ([0607d81](https://github.com/chrisgriffin/token-atlas/commit/0607d81dcc66ba8029773a08c68bdc4b11c26706))
* **spec:** name the test for each edge case ([c863c31](https://github.com/chrisgriffin/token-atlas/commit/c863c31651a7c90c4325286b208b9272ff59cd88))
* **spec:** tick the tasks ([8c91c2d](https://github.com/chrisgriffin/token-atlas/commit/8c91c2dc840ce2ec9b694d0570d756e49d1d0f15))
* **spec:** tokens from npm packages, and exported names in markup ([dd4c066](https://github.com/chrisgriffin/token-atlas/commit/dd4c06632f10b850997f67fc6048423a1939f29f))
* **spec:** write down the visual editor's design decisions ([a3a2ce4](https://github.com/chrisgriffin/token-atlas/commit/a3a2ce41b2013c3a4c7b09dd8018584e72803476))
* write down the visual editor's design decisions ([5058973](https://github.com/chrisgriffin/token-atlas/commit/5058973523189b32b1373f4ef33ff9910daf8fb1))

### Code Refactoring

* simplify how lint picks and words its themes ([fa86e73](https://github.com/chrisgriffin/token-atlas/commit/fa86e73bbeba49fda19943189459f0c442ff5d9c))

## [1.1.2](https://github.com/chrisgriffin/token-atlas/compare/v1.1.1...v1.1.2) (2026-12-14)

### Bug Fixes

* **ci:** grant the evaluator gate checks: read ([4e51a6d](https://github.com/chrisgriffin/token-atlas/commit/4e51a6db5da6cf5c71ec7f6db73bd1a592dc216b))
* **ci:** the gate stub names the gate job's five grants ([5271097](https://github.com/chrisgriffin/token-atlas/commit/527109720f703b314bf0272f34fd61204abc1595))
* **codeowners:** give the owner every CLAUDE.md ([e9db522](https://github.com/chrisgriffin/token-atlas/commit/e9db522fb438adf14813944d624fe52877e618bf))
* **codeowners:** run the full gate on a CODEOWNERS-only change and skip globs in the path check ([f8dc4d3](https://github.com/chrisgriffin/token-atlas/commit/f8dc4d300c30a92b33b2ab36402d7a1af0111d45))
* **deps:** raise the glob override to the patched 14.0.6 ([6841614](https://github.com/chrisgriffin/token-atlas/commit/6841614f5006e7d5cb467884a593b30620e078f0))
* **deps:** raise the minimatch override to 11.0.8, past the escape() advisory ([f28d718](https://github.com/chrisgriffin/token-atlas/commit/f28d718deeee186ef78a3716f7751a8df17dbf6f))

### Documentation

* **claude:** point the fleet rules at issue-filing.md, not _conventions.md ([cf6ce8c](https://github.com/chrisgriffin/token-atlas/commit/cf6ce8cbe31f3959b1479adffbf233346e87cf98))
* **spec:** carry the Runnable line's result in its exit code ([3276771](https://github.com/chrisgriffin/token-atlas/commit/3276771cea0e1f692c20bf0a7210a11a94f7d07e))
* **spec:** Dependabot glob update: the scheduled npm update job fails on develop ([0ecf3bc](https://github.com/chrisgriffin/token-atlas/commit/0ecf3bcb493ddf47943bb9354aa2557f5c876798))
* **spec:** give the owner every CLAUDE.md in CODEOWNERS ([706bf34](https://github.com/chrisgriffin/token-atlas/commit/706bf343ca865f83efa18fdf3e835baafbc83a7b))
* **spec:** make [#110](https://github.com/chrisgriffin/token-atlas/issues/110)'s Runnable the npm audit check the fix turns green ([3d3c783](https://github.com/chrisgriffin/token-atlas/commit/3d3c7836a7fbef98bf99ef9ebda0a2530c33d12f))
* **spec:** narrow CODEOWNERS to the paths that wait for the owner ([58846ce](https://github.com/chrisgriffin/token-atlas/commit/58846cebfd5342bb8c95313b80df204d21d78551))
* state the 100% coverage bar and tick the spec ([#133](https://github.com/chrisgriffin/token-atlas/issues/133)) ([e637a92](https://github.com/chrisgriffin/token-atlas/commit/e637a92fe3e2bd8dc2de961ebdfa9aef632f5e96))

## [1.1.1](https://github.com/chrisgriffin/token-atlas/compare/v1.1.0...v1.1.1) (2026-11-30)

### Bug Fixes

* answer the Evaluator on the production-build gate ([a017993](https://github.com/chrisgriffin/token-atlas/commit/a0179935c41f0bf9a705490f1882919b46a969bc))
* **deps:** override minimatch and glob past GHSA-g3hv-75wg-m249 ([fc35263](https://github.com/chrisgriffin/token-atlas/commit/fc352635ed6954ab1b482d4380f4baa0af3be0ef))
* **release:** grant id-token: write so Open VSX publishes by trusted publishing ([6a710e7](https://github.com/chrisgriffin/token-atlas/commit/6a710e7a334f854a8171a53277214ae0e2aabd14))
* **test:** compare prerelease identifiers and drop build metadata in the security check ([b910d74](https://github.com/chrisgriffin/token-atlas/commit/b910d74bc4d442d0567a0e03abb507d545f0016a))
* **test:** order a prerelease before its release in the security-overrides check ([9f7221a](https://github.com/chrisgriffin/token-atlas/commit/9f7221a3d05fee3ca1e4ff855156c324a04fad48))

### Documentation

* add the Knip step to the gate docs and the spec's plan ([#104](https://github.com/chrisgriffin/token-atlas/issues/104)) ([6520f91](https://github.com/chrisgriffin/token-atlas/commit/6520f917886bc565f7d72dcaa864eaf8f68cd218))
* **claude:** point the verify gate at build-check.yml and fix the spec-target cite ([615355c](https://github.com/chrisgriffin/token-atlas/commit/615355c00be5810c1d9828f7f848bd21ddde0b07))
* **claude:** take the fleet's shared CLAUDE.md shape ([ade9ecd](https://github.com/chrisgriffin/token-atlas/commit/ade9ecd68a3cbf0de691c40e5d764d0de2ebf6d1))
* **readme:** explain the DTCG schema's warning on $root references ([5e08eef](https://github.com/chrisgriffin/token-atlas/commit/5e08eef2c8140888d5c44c3f00fa4bbe6580c4fe))
* **readme:** name the schema's $root warning generically ([e83a0e4](https://github.com/chrisgriffin/token-atlas/commit/e83a0e4e9cc4f2ac19c6561e8e3d8c26db98ef54))
* **release:** correct the stub's secrets comment and ADR-004's token exposure ([075a771](https://github.com/chrisgriffin/token-atlas/commit/075a7715bea8f7308926c693c080495770f89d87))
* **release:** name deleting VSCE_PAT on 2026-12-01 as the step that keeps the run green ([0c87c80](https://github.com/chrisgriffin/token-atlas/commit/0c87c8045a0398f84a71d825ff79af4255a6296c))
* **release:** name the manual Marketplace upload owed once global PATs retire on 2026-12-01 ([b839529](https://github.com/chrisgriffin/token-atlas/commit/b83952941f91d192a678384d0b2e990d77db6a54))
* **spec:** CI builds what ships ([43b8494](https://github.com/chrisgriffin/token-atlas/commit/43b8494e3e6790b505d499e74abc17fc6d6d74eb))
* **spec:** Dependabot minimatch update fails on every attempt ([b05b277](https://github.com/chrisgriffin/token-atlas/commit/b05b27771221688bf4a3aab675e315077aa92622))
* **spec:** grant id-token: write so releases reach Open VSX by trusted publishing ([50c9e93](https://github.com/chrisgriffin/token-atlas/commit/50c9e934bfd0fe26e77209ee02d3bbd158baec01))
* **spec:** record the measured CI time and tick T022 ([c0be18c](https://github.com/chrisgriffin/token-atlas/commit/c0be18cf320fd9c95f8d81e7353db845413fdc22))
* **spec:** releasing.md says the Marketplace gets a manual .vsix upload from 2026-12-01 ([8fa2e23](https://github.com/chrisgriffin/token-atlas/commit/8fa2e23befafb52cbb5e683d18544996f1843923))
* **spec:** say the overrides force parents past their declared majors ([abd9b70](https://github.com/chrisgriffin/token-atlas/commit/abd9b70195368359273fa2c1d5f9a7f4e33aacdb))
* **spec:** the README says a $root reference's "Expected object" warning comes from the DTCG schema ([160f36e](https://github.com/chrisgriffin/token-atlas/commit/160f36ecbbaffb9f33bbebba6063540fc82d8375))
* **spec:** two test comments cite a moved issue ([116ef55](https://github.com/chrisgriffin/token-atlas/commit/116ef55bd4df2c2d3624ae5ee04faed8fe9d6ca2))

## [1.1.0](https://github.com/chrisgriffin/token-atlas/compare/v1.0.0...v1.1.0) (2026-11-07)

### Features

* **deprecation:** carry out a token deprecation — mark it, move its uses, remove it once unused ([384b339](https://github.com/chrisgriffin/token-atlas/commit/384b339187e43a3f5c8c751ff37888a24bb6fcc1)), closes [#28](https://github.com/chrisgriffin/token-atlas/issues/28)
* **deprecation:** put the workflow behind tokenAtlas.deprecationWorkflow and keep renamed names as aliases ([c3620e1](https://github.com/chrisgriffin/token-atlas/commit/c3620e1b6b742a02a323c5fa7f438c9014425d08))
* **editor:** a right-click menu on the visual editor's tokens and groups ([f2b1151](https://github.com/chrisgriffin/token-atlas/commit/f2b11516367597f53dfd9d107b5efa9388637f6d)), closes [#48](https://github.com/chrisgriffin/token-atlas/issues/48)
* **editor:** ask before the right-click menu deletes a token or group ([a0a6f7e](https://github.com/chrisgriffin/token-atlas/commit/a0a6f7eedb2993b102c0079e507ad1ec8a13a711))
* **editor:** Find All References lists its results in the visual editor's detail panel ([195538a](https://github.com/chrisgriffin/token-atlas/commit/195538acb6ade733d862cbeda44827abf207ebbf))
* **rename:** title the rename that skips the alias "Rename Without Alias" ([9d24cf1](https://github.com/chrisgriffin/token-atlas/commit/9d24cf17fa5e6cc999445d597a2b747b4570fd5f))

### Bug Fixes

* **deprecation:** point the Enter/Escape comment at the prompt line ([03a5fa8](https://github.com/chrisgriffin/token-atlas/commit/03a5fa8f18e9b0834ed899569376f566e85e4f64))
* **deprecation:** shorter copy in Deprecate Token…'s reason box and replacement picker ([c04a6e2](https://github.com/chrisgriffin/token-atlas/commit/c04a6e2d203174d6cc57b1e8ff098adbb577fef7))
* **deps:** pin patched serialize-javascript and @azure/msal-node ([c08edd6](https://github.com/chrisgriffin/token-atlas/commit/c08edd6e0112f279c33cfbad4e073bfcd5ea96a2)), closes [#34](https://github.com/chrisgriffin/token-atlas/issues/34)
* **editor:** a group's delete count takes in overrides the view keeps a row for ([ce8c4cb](https://github.com/chrisgriffin/token-atlas/commit/ce8c4cb5999534592df6e87ac875b37fc463de4d))
* **editor:** an inherited group heading's right-click menu offers no Rename or Delete ([851391c](https://github.com/chrisgriffin/token-atlas/commit/851391ce2a63838532dfec018930e9c89aad6ba6)), closes [#58](https://github.com/chrisgriffin/token-atlas/issues/58)
* **editor:** count every row a menu delete takes out of the view ([5eabd66](https://github.com/chrisgriffin/token-atlas/commit/5eabd66f73e06ef6bf780df10661c25638247292))
* **editor:** keep Referenced by honest and contained ([3ab34b2](https://github.com/chrisgriffin/token-atlas/commit/3ab34b2bb23ff4f09fac880b26897b19d23af0d8))
* **editor:** menu delete counts what leaves the view and skips inherited groups ([505fd55](https://github.com/chrisgriffin/token-atlas/commit/505fd55bf4ae47fd4bae931efca66263bbab8f1e))
* **editor:** menu references keep their tab, panel follows menu edits ([bc90eaa](https://github.com/chrisgriffin/token-atlas/commit/bc90eaa2ad20ef512b94912b57cd5907be6dc8fc))
* **editor:** name $ref and parse errors right in the menu Delete prompt ([c1b2f4b](https://github.com/chrisgriffin/token-atlas/commit/c1b2f4ba1d507be50a37a57027acf71e8d914799))
* **editor:** name the $extends that loses a row, not an inner $ref that holds ([379a78e](https://github.com/chrisgriffin/token-atlas/commit/379a78e6006f35a910369afdbcabce6272e34e74))
* **editor:** the Delete prompt names the key that placed each inherited row ([373c51a](https://github.com/chrisgriffin/token-atlas/commit/373c51afd9f6c17087f5d8f4467bb872f4cb63f8))
* **editor:** the detail panel follows every menu edit ([bfd61f4](https://github.com/chrisgriffin/token-atlas/commit/bfd61f4d8ca01eb928eea43d3136c2b4848828f1)), closes [#55](https://github.com/chrisgriffin/token-atlas/issues/55)
* **editor:** the inherited-row refusal names the $extends that supplies the row ([dacd4e3](https://github.com/chrisgriffin/token-atlas/commit/dacd4e3b9252e0c0596963f1ea5a4780a31209f5))
* **editor:** the refusal's supplier check covers headings and cross-file targets ([51bffae](https://github.com/chrisgriffin/token-atlas/commit/51bffae8f9b13e75c0555d68f76bd6b41d8d8291))
* **host:** guard menu rename/delete on the same per-panel state receive reads ([c5ac965](https://github.com/chrisgriffin/token-atlas/commit/c5ac9655c850bb8df018a91257fe634978c2b8bb))
* **host:** say the Token Editor closed when a menu rename or delete outlives it ([39db1bc](https://github.com/chrisgriffin/token-atlas/commit/39db1bcc5c05a0830a65ff855c7e776a8570d5c7)), closes [#65](https://github.com/chrisgriffin/token-atlas/issues/65)
* **host:** tell the Token Editor about an F2 rename once its edit lands ([cb40e17](https://github.com/chrisgriffin/token-atlas/commit/cb40e171949dda5e09aab32f4f1eda8e3de49227))
* **host:** tell the Token Editor about an F2 rename only when its own edit lands ([4ebfcef](https://github.com/chrisgriffin/token-atlas/commit/4ebfcefced590b8e190b121bc7411bd4383cea5b))
* **rename:** leave DOM style properties in JS/TS alone ([100a782](https://github.com/chrisgriffin/token-atlas/commit/100a782aafd75c5f986cd74b76c11ffa0faceeff)), closes [#16](https://github.com/chrisgriffin/token-atlas/issues/16)
* **rename:** skip a style object's key even when imported, keep declare exports ([1bd4abd](https://github.com/chrisgriffin/token-atlas/commit/1bd4abd177c39c268d84410e247eae6ce80eefa6))
* **test:** name a VS Code startup hang in the integration step ([3f7a2af](https://github.com/chrisgriffin/token-atlas/commit/3f7a2afc54e992581a93d801486bebca10118f05)), closes [#2](https://github.com/chrisgriffin/token-atlas/issues/2)
* **webview:** offer no rename, move or delete in an inherited row's panel ([a4201c2](https://github.com/chrisgriffin/token-atlas/commit/a4201c2e7e7b035ced078e7b2363c953e22f1ca2)), closes [#62](https://github.com/chrisgriffin/token-atlas/issues/62)

### Documentation

* **adr-002:** name the destructured tokens key that rename skips ([a6d9f36](https://github.com/chrisgriffin/token-atlas/commit/a6d9f36ee1071cb6b6a3baa3e1777a9a37366bfc)), closes [#37](https://github.com/chrisgriffin/token-atlas/issues/37)
* **adr-002:** say which side reads undefined after the rename ([4e5b0e8](https://github.com/chrisgriffin/token-atlas/commit/4e5b0e87c9847480253639db8d4ac831efc514fb))
* **deprecation:** fix the test count and name the replacement check ([8e93f44](https://github.com/chrisgriffin/token-atlas/commit/8e93f44609c983ec240460f1bb21fcc61cf8337e))
* **deprecation:** say which parts work with the workflow setting off ([700a392](https://github.com/chrisgriffin/token-atlas/commit/700a392e67380bd2ccd9c01b30d6ea7cc2b52785))
* **design:** list renamed, deleted and the uri field in the host-to-webview contract ([5f4c907](https://github.com/chrisgriffin/token-atlas/commit/5f4c907957f25dd145b09f9f1bc39d751a719d60))
* **design:** name all three Delete refusals; inheritedVia only on tokens ([a85ca15](https://github.com/chrisgriffin/token-atlas/commit/a85ca15ef43492ff2a9a45e69f3a6aac07e44234))
* **design:** name group-level $ref beside $extends for an inherited heading ([f740318](https://github.com/chrisgriffin/token-atlas/commit/f7403180c3deba29028770f2c31fd625ca6939d3))
* **design:** name the commands that send renamed and deleted ([8118b49](https://github.com/chrisgriffin/token-atlas/commit/8118b4980b050933a41a057d161d4542622c443d))
* **evaluator-gate:** say v1 reads the token as the ops-checkout fallback ([7ed8ae0](https://github.com/chrisgriffin/token-atlas/commit/7ed8ae0e88fcf0fe02b44d3e216d12a529d9aed2))
* give the reason in words instead of old-tracker issue numbers ([be998b0](https://github.com/chrisgriffin/token-atlas/commit/be998b07744ce296e7c78eff4284933f4afb0bad)), closes [#41](https://github.com/chrisgriffin/token-atlas/issues/41)
* **release:** say a release also publishes to Open VSX ([b4d9895](https://github.com/chrisgriffin/token-atlas/commit/b4d98956c87a1d117e400348a60b9924d15fef7e)), closes [#21](https://github.com/chrisgriffin/token-atlas/issues/21)
* **rename:** name the shorthand style key as a known limit ([050f1ac](https://github.com/chrisgriffin/token-atlas/commit/050f1acaa698ede1409c7805ce62fde84fd6c1c4))
* **spec:** a host test that runs an unregistered command id fails ([19bc32d](https://github.com/chrisgriffin/token-atlas/commit/19bc32d8ee3a1eb23d62dcbf66e5e4714bcf5b8a))
* **spec:** a right-click menu on the visual editor's tokens and groups ([a90349c](https://github.com/chrisgriffin/token-atlas/commit/a90349c505050a1df08a1550af7a083b4c478645))
* **spec:** adopt the regroomed runnable line for [#54](https://github.com/chrisgriffin/token-atlas/issues/54) ([e146f56](https://github.com/chrisgriffin/token-atlas/commit/e146f566c0beb548e9c91790cc6a3728907f756e))
* **spec:** an inherited group heading's right-click menu offers no Rename or Delete ([1cfbfed](https://github.com/chrisgriffin/token-atlas/commit/1cfbfed4846334dfab5f58a2e32034dff8b32e9a))
* **spec:** carry out a token deprecation — mark it, move its uses, remove it once unused ([6eeb7a1](https://github.com/chrisgriffin/token-atlas/commit/6eeb7a1a3282e8fcc6e8add781db6388839d7585))
* **spec:** committed files carry no retired spec section and no private references ([071619e](https://github.com/chrisgriffin/token-atlas/commit/071619e29b552ee829c6ce7a8998454ef892e3d2))
* **spec:** Delete from the visual editor's right-click menu asks before removing a token or group ([6c4e91f](https://github.com/chrisgriffin/token-atlas/commit/6c4e91f5e5e2062d7f4b9d9ca333417364aa742a))
* **spec:** Deprecate Token…: shorter copy in the reason box and the replacement picker ([8e94a01](https://github.com/chrisgriffin/token-atlas/commit/8e94a018638825e297aa7879519b8fbb5189a36e))
* **spec:** design.md's message contract lists the renamed and deleted messages the host sends the webview ([5eb099e](https://github.com/chrisgriffin/token-atlas/commit/5eb099e8b5b83fd343284808251f0edc099b4e28))
* **spec:** Find All References shows its results in the visual editor's detail panel ([c9620d4](https://github.com/chrisgriffin/token-atlas/commit/c9620d490782b33165971a4669979aebcf4378ce))
* **spec:** give every spec folder a unique number ([1b14a53](https://github.com/chrisgriffin/token-atlas/commit/1b14a535da0400e921127a4487bbd5244d78b7e4))
* **spec:** make the deprecation runnable line actually red ([afaed56](https://github.com/chrisgriffin/token-atlas/commit/afaed56771025339608f28043b1c53ce2b6f0659))
* **specs:** drop the retired owner-ask section and private references ([d5dc5d8](https://github.com/chrisgriffin/token-atlas/commit/d5dc5d8ca96f7d2d5f995479627fcc9a5e65a4d3))
* **specs:** drop vault paths and operator mechanics from rewritten specs ([33bc37c](https://github.com/chrisgriffin/token-atlas/commit/33bc37c4704eebbe9c0472b022bc753cc70b873d))
* **specs:** give every spec folder a unique number ([d22cf98](https://github.com/chrisgriffin/token-atlas/commit/d22cf98dbbc5b9e61229035ef7e637b9c70d9071))
* **specs:** name the token reset as a precondition, drop "or expired" ([41ed727](https://github.com/chrisgriffin/token-atlas/commit/41ed72754646554259962064ef55a01d7b61d14f))
* **specs:** plan says the menu counts view rows a delete removes ([df941a5](https://github.com/chrisgriffin/token-atlas/commit/df941a51dc36e28b7e2428102a970c3b04226f3b))
* **specs:** state why the 019 drop-changelog folder is kept ([1cfa9b7](https://github.com/chrisgriffin/token-atlas/commit/1cfa9b7b185340890dc6be395285a14a1d97752e))
* **spec:** the detail panel follows a token renamed with F2 ([12c33f0](https://github.com/chrisgriffin/token-atlas/commit/12c33f0f5d68183b73467127a953c9fdc35651fe))
* **spec:** the detail panel follows every right-click menu edit ([3e98b33](https://github.com/chrisgriffin/token-atlas/commit/3e98b3300d74903af638a6ba188581c114b441ba))
* **spec:** the detail panel offers no Rename, Delete or Move on an inherited row ([f9a4f68](https://github.com/chrisgriffin/token-atlas/commit/f9a4f68610251801246d837af2b516a89ea1f45d))
* **spec:** the host test stub runs VS Code's built-in commands and keeps a re-registered command ([7da03e1](https://github.com/chrisgriffin/token-atlas/commit/7da03e15b81fcee08a434043ecefd6887b1ebbca))
* **spec:** the workflow stub and timeout tests also check a workflow file named .yaml ([f1b5472](https://github.com/chrisgriffin/token-atlas/commit/f1b54729d3555392b511da2d52c165893d9f9aeb))
* **spec:** title the rename-without-alias command "Rename Without Alias" ([14ebd42](https://github.com/chrisgriffin/token-atlas/commit/14ebd425fbb1d13cd741a9a7dbf5fba527fb1dc1))
* **webview:** say GroupDetail edits only an owned group, and name $ref ([82cfd5f](https://github.com/chrisgriffin/token-atlas/commit/82cfd5f58493c266e9cf6ca5bafbe3e919e202fb))

### Build System

* adopt the shared configs from chrisgriffin/config ([a098b77](https://github.com/chrisgriffin/token-atlas/commit/a098b77e991fd2a2f6822562a0d8132b425e948e)), closes [#32](https://github.com/chrisgriffin/token-atlas/issues/32)

## [1.0.0](https://github.com/chrisgriffin/token-atlas/compare/v0.30.2...v1.0.0) (2026-10-23)

### Features

* **listing:** name Chris Griffin as author, with chrisgriffin.io ([fbceb78](https://github.com/chrisgriffin/token-atlas/commit/fbceb78c5559e4c482e04220735f4ef02a76d53c))

### Bug Fixes

* **color-picker:** write the picked color as the visual editor does, keeping an explicit alpha ([106b323](https://github.com/chrisgriffin/token-atlas/commit/106b323ec581703bb8aafa43c001d4bedf8706a0))
* **color:** write a 6-digit hex, read only well-formed colors and blend alpha into contrast ([d0086eb](https://github.com/chrisgriffin/token-atlas/commit/d0086ebc39fc8db016b9d2d3d30f635a2323f6af))
* **core:** follow DTCG 2025.10 and keep the file's formatting ([1855cfe](https://github.com/chrisgriffin/token-atlas/commit/1855cfe31ea18cf5b39f51c321daf6ba2c33213c)), closes [#10](https://github.com/chrisgriffin/token-atlas/issues/10)
* **core:** keep a blank token file free of a syntax error ([53f19e2](https://github.com/chrisgriffin/token-atlas/commit/53f19e2893ca1e4858576e722573d8ba3b1d38eb))
* **deps:** bump @types/node to ^22 and move vitest config to projects ([73a0cf1](https://github.com/chrisgriffin/token-atlas/commit/73a0cf1826843248d218c5f9eb531c61be5fe905))
* **exports:** match only stylesheet variables, so rename never rewrites a CSS property ([09d7342](https://github.com/chrisgriffin/token-atlas/commit/09d7342feccba0066e6456ef03c87a31a3553bf7))
* **host:** index a .json file created after the scan once it holds tokens ([f6f105c](https://github.com/chrisgriffin/token-atlas/commit/f6f105cf116d7866a2780066e6f04897a07d348e))
* **host:** update the token index per edit, and close host gaps before 1.0 ([d309e28](https://github.com/chrisgriffin/token-atlas/commit/d309e28fbd5271ab4d4d6373735ba01aaf3e207b))
* **lint:** report a contrast pair with an undefined foreground, and allow a leading digit in PascalCase ([f166de3](https://github.com/chrisgriffin/token-atlas/commit/f166de3a69b34ec94acfe3b937d3947281d3570a))
* **listing:** publish under the chrisgriffinio Marketplace publisher ([6956465](https://github.com/chrisgriffin/token-atlas/commit/69564657f4f405be12f6a397e90baaca78895560))
* **listing:** ready the README, manifest and package for the Marketplace ([99f7ae2](https://github.com/chrisgriffin/token-atlas/commit/99f7ae2ae1a8249e2f070ce1e2c40556502b269a)), closes [#7](https://github.com/chrisgriffin/token-atlas/issues/7)
* **new-file:** drop trailing dots and refuse Windows device names ([58ccc1e](https://github.com/chrisgriffin/token-atlas/commit/58ccc1e533eef815ec8a58c22d18c8d54b0e9391))
* **rename:** keep one name check, in core, and refuse $root ([29dc8d5](https://github.com/chrisgriffin/token-atlas/commit/29dc8d5e2826fbea0ccf05434ac5b968434fe32e))
* **units:** show rem conversions to 4 decimals, so 1px reads 0.0625rem ([aa92796](https://github.com/chrisgriffin/token-atlas/commit/aa9279609b0f0f548bcbed4222def3405ef55316))
* **webview:** stop composite edits corrupting values and keep the panel's place ([89ff08c](https://github.com/chrisgriffin/token-atlas/commit/89ff08c18aba3185a18d40d0110f5cbb93098a11)), closes [#8](https://github.com/chrisgriffin/token-atlas/issues/8)

### Documentation

* **readme:** credit Chris Griffin with a link to chrisgriffin.io ([b5de2a3](https://github.com/chrisgriffin/token-atlas/commit/b5de2a374b136a2b3c347738ef1d0cd3d517ec2e))
* **spec:** core model follows DTCG 2025.10 and keeps the file's formatting ([7f0a577](https://github.com/chrisgriffin/token-atlas/commit/7f0a5775f812ed41d4cadc4d8990bd2c94d7e286))
* **spec:** host layer fixes before 1.0 ([efc5b84](https://github.com/chrisgriffin/token-atlas/commit/efc5b841430e4eadf4d37b41a1f8a709ca5a4fe0))
* **spec:** match the merge-order criterion to issue [#12](https://github.com/chrisgriffin/token-atlas/issues/12) ([24e07df](https://github.com/chrisgriffin/token-atlas/commit/24e07dfa7170d4265628e29f9de9a6f811de464b))
* **testing:** name the webview project, not environmentMatchGlobs ([ba30bdc](https://github.com/chrisgriffin/token-atlas/commit/ba30bdc8566a6ea353977f1c9d4128a079a821f4))

## 0.30.2 (2026-10-21)

First public release.
