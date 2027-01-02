# Changelog

All notable changes to Verso are documented in this file.

## [1.68.0] - 2027-01-02

### Added

- **Folders can be dropped on Verso on Windows**, as on a Mac.
- On a Mac, the analysis of the photos can be paused where its progress is shown. File Details names the camera or the scanner, and the copies of a face can be seen one by one.

### Changed

- **Verso does nothing when there is nothing to do.** On a Mac, a window left open used up to 23% of a processor core without a reason; it now uses none. On Windows, a hidden window no longer asks for anything.
- **On a Mac, the analysis waits when the battery is in use or when the Mac is hot**, and goes on by itself afterwards. **Resume** does not wait for the power. It also leaves the graphics processor to the screen.
- **New photos are analyzed when they arrive**, and not only at the next start. Opening Verso again no longer reads what is already known.
- **Folders, tabs and photos open faster.** What left the screen is no longer prepared or drawn, and small pictures are made for what is being looked at.

### Fixed

- **The chosen photo stays** when a name, a date or a search takes it out of the list, until another one is chosen.
- **What is being typed or answered stays on the screen** while the analysis finds something new: questions, faces, printed dates and events.
- **A window that failed stays open** with what was typed, and says why: new folder, album, name of a photo, merge, faces and cleanup.
- An answer that arrives late goes to the photo or folder it was about, and not to the one that was opened since.
- Choosing the contact of a person can be undone.
- An action that works no longer repeats the message of an earlier problem.
- What is copied to similar photos goes to those of the folder it was asked for, and one undo takes everything back.
- On a Mac, the overview also says how many photos stay at the top of a folder.
- On Windows, a photo in large stays open when it is renamed or moved, and Escape leaves the words added to names as they were.

## [1.67.0] - 2027-01-02

### Added

- **An answer can be undone.** After "No" to a suggestion, "This Is Not …" or "Same Event", Verso says "Noted." with an Undo button. In the settings, **Suggest Them Again** brings back everything that was refused.
- **The birth and the contact of a person can be corrected.** On the page of a person, **Birth and Contact…** shows what Verso knows. Choosing another contact also replaces the year that came from the wrong one.
- **Folders that are always used can be forgotten.** The organization of a folder lists where new photos go by themselves, with a **Forget** button.

### Fixed

- **Use Last Date and Place** takes both again. Each field is saved when it is left, and only the last one was remembered.
- **Erasing the date or the place of a photo removes it.** Before, the old one came back.
- **One undo takes back an event as a whole**: the dates, the place, the album and the answer.
- After Undo on a corrected name, the page of the person follows, instead of staying empty.
- A year that is not possible stays on the screen with what to write, instead of disappearing.
- The choices for new photos stay when a word of their names is ignored, and an unchecked "always" is forgotten.
- The photo of a question stays on the screen while its date is being typed, and an event that is open does not close by itself.
- On Windows, Verso asks before it forgets all the analyses, as on a Mac.
- On Windows, a second click on "Split the scanned image" no longer starts the work twice.

## [1.66.0] - 2027-01-02

### Added

- **On a Mac, Verso updates itself.** One click downloads the new version, checks it, puts it in the place of the old one and opens it again. Nothing has to be dragged to Applications anymore. Photos and settings stay as they are. Someone who went on with their photos in the meantime chooses when Verso restarts. From a place where it cannot replace itself, such as the disk image, Verso says so and the browser downloads it.
- **The faces are under "People", beside the photo.** A click on a face names it, or changes its name. Faces that nobody named yet are there too.
- **Someone named by mistake is corrected in one go.** On the page of a person, **Change the Name…** gives the right name to all the photos, and **This Is Not …** only to the chosen ones. Without a name, the wrong one is only removed. Undo takes it back.

### Fixed

- **A new version is announced while Verso stays open**, not only when it starts: in the window, and on a Mac in the menu near the clock and in the Dock. The button always shows something at once.
- **The contact stays in the list when its name is typed in full**, and the group of faces stays open when the analysis finds more of them.
- When a face gets another name, the wrong name also leaves the list of people and the keywords of the photo.

## [1.65.0] - 2027-01-02

### Changed

- **The tools of an open photo are icons above it**, in the same order on a Mac and on Windows: rotate, crop, name faces and restore colors. Nothing common waits in a "…" menu. Rotate turns left, and right with the Option or Alt key. On a Mac, the toolbar also has Favorite, Share and **Edit**, and the tabs of the folder come back with the other photos.
- On Windows, a slider sets the zoom of a photo in large, a right click shows the menu of the photo, and the slideshow is beside the zoom.
- On Windows, the overview looks like the one of the Mac: what there is to do comes first, and the empty panel at the right is gone.
- On Windows, the panel of a large photo no longer says the date, the place and the people twice.

### Fixed

- **On Windows, a photo in large comes back after a dialog.** Naming faces, cropping or restoring closed it.
- On Windows, the message that offers Undo shows above a photo in large, instead of behind it.
- On Windows, the button that showed the details of a photo said "Edit".
- On Windows, a percentage no longer says 100% when a photo is still missing something.
- On a Mac, in a small window, the message that offers Undo was reduced to dots.

## [1.64.0] - 2027-01-02

### Added

- **Edit a photo in the app that you use.** Choose it once, or let Verso take the only app for photos of the computer: **Edit in Photomator**, for instance, is then in the menu of a right click, in the **Photo** menu of the Mac (Command-E) and in the large view on Windows. Verso shows the result when the app saves.
- **A new app is noticed.** After you install an app for photos, Verso says it once and offers to use it.
- **The settings have a page for your apps.** It says which app edits the photos, and which ones are in **Open With**. On a Mac, an app that the list does not have can be added, and one that you find with **Other…** stays in the menu.

### Changed

- On a Mac, the microphone and speech recognition are one line in the settings, **Dictation**, with one button.
- On a Mac, **Open With** no longer lists the apps that developer tools keep in hidden folders.

## [1.63.0] - 2027-01-02

### Changed

- **On a Mac, Verso follows the Mac.** It is light or dark like everything else, and it speaks the language of the Mac, menus included. Another language for Verso alone is chosen in System Settings, and the settings of Verso open the right page. Windows keeps its own settings.
- **Large text is large everywhere** on a Mac: buttons, menus of choices, titles and columns follow it too.
- **A date with two readings offers both.** "5 7 94" can be July 5 or May 7: one click says which.
- **Files can stay at the top of a folder.** Verso remembers it and does not ask about them again. A line in the overview still lets you sort them.
- Restored and cropped copies have a name in your language, such as "Plage_restaurée.jpg". The names of earlier copies are still recognized.
- The PDF book starts with your choices of the last time.
- **More ways to write a date**: "summer 1978", "around 78", "1978?", "the 70s" or "early 1970s", in English and in French.
- **A smart album can change.** When you look for something else in it, **Update Album** keeps the new search. On a Mac, **Show the Album Again** comes back to the first one.
- Files that still have the name of a camera stay where they are until you choose a folder for them.
- A problem of the disk is told in your language: "the name is too long", without a number.
- **The buttons stay on one line.** In a small window, those without a place wait in a "…" menu, and the filters become a list. On Windows, this is true above the photos, in the large view of a photo, in the overview and in the organization.
- On Windows, the news and the welcome show the logo in your color, as on a Mac.

### Fixed

- **On a Mac, the calendar saves the day that you click.** In some time zones, or in the evening, it saved the day before or after.
- **Undo does what its message says.** It gives back a folder that is gone, and finds a free name when the old one is taken. The button of an old message goes away as soon as you do something else. An action that changed nothing no longer offers to undo an older one.
- **A text typed for several photos stays theirs** when you click one of them.
- On Windows, photos that a search or a filter hides are no longer chosen: nothing changes what you do not see.
- When you turn on the numbers, only the photos that come after get one.
- A destination that you chose for good is followed also without the numbers.
- On a Mac, a click on the name of a photo puts the cursor in it, and the new name is kept when you click another photo.
- On a Mac, an error has the title of its own action, a birth year that is not possible says what to write, and export says which files it leaves out.
- On a Mac, photos that take the name of their folder say so, with **Undo**.
- On Windows, the photos stay on the screen in a small window, the circle of a photo adds it to the others, and an empty filter says so.
- On a Mac, VoiceOver no longer stops on the small pictures of the list, and it names the search field.
- On Windows, a notice in the former language goes away when the language changes.
- On Windows, the photos of a person no longer cover the panel below them in a small window.
- On Windows, Escape in a menu closes only the menu, not the large photo behind it.

## [1.62.0] - 2027-01-01

### Added

- **A welcome for someone new.** The first time, three short pages say what Verso does, where things are, and how to begin. The last one opens the first folder. They can be left at any time.
- **What is new after an update.** When a version brings something to see, Verso says it once, in a few lines. A version that only corrects problems shows nothing.
- Both can be read again: in the **Help** menu on a Mac, and in the settings on Windows.

## [1.61.1] - 2027-01-01

### Fixed

- **Pictures that look the same can stay.** **Keep All** says that you want them all, and Verso only asks again when a new one looks the same. Keeping several photos in a merge says it too.
- A copy that you asked Verso to make, restored or cropped, is no longer offered for a merge with its original.
- A photo that has its restored copy is not offered for a restoration again, also when you restored it by itself.
- The export of photos starts with your choices of the last time.
- On Windows, a new version that you do not want is not announced again each time the app opens. The settings still offer it.
- On a Mac, photos that you print right after you open a folder are on a wide page when most of them are wide.

## [1.61.0] - 2027-01-01

### Changed

- **Verso no longer asks what your contacts already say.** As soon as it can read them, it takes the birth years of everyone who is named in your photos, in every folder. "Maman" is found by the family of your own card, or by a nickname. A year that you correct in your contacts is corrected in Verso too.
  - It still asks when two contacts have the same name, or when a photo is older than the birth. What you wrote yourself is never changed.
  - If someone has another name in your contacts, **Choose Contact…** says who it is. If the contact has no birth year, Verso says so.
  - The settings list the years that come from your contacts.

### Fixed

- **A question that was answered once is not asked again:**
  - "Who is it?" no longer asks about the only face of a photo when its person is already in the list.
  - Someone who was named in one folder is recognized, and their name is suggested, in all the others.
  - "Helene" and "Hélène" are one person: a corrected name keeps its birth and death years.
  - A date that looks impossible can be right: **The Date Is Right** keeps it, and it is not reported anymore.
  - Photos of the same scene that you ignored are not offered again after the next change.
  - On a Mac, **I Already Have a Copy** ends the warning about the backup, and choosing a disk takes it away at once.
- After the download of the model that describes photos, the description that you asked for begins by itself.
- On a Mac, Verso says "Speak naturally" only once it listens.
- On Windows, the faces to name follow a name that you just gave, and importing contacts refreshes the open folder.

## [1.60.0] - 2027-01-01

### Changed

- **Verso changes no name until you ask.** A new folder keeps all its names, and nothing is offered when you add it. To number the new photos, turn it on in Organization. Folders that you already have keep their settings.
- **What you write about one photo is saved by itself**, when you leave the field or go to another photo. For several photos, one button says what it does: "Date 7 Photos".
- **A proposal is saved when you accept it.** To date a photo takes two clicks instead of three, and a click on a day of the calendar is enough.
- **Fewer questions.** An album or a folder is removed at once, and the message has an **Undo** button. The menu names every change that it takes back, also the birth and death years.
- **Clearer words**: folders, captions, book, "Look for New Photos", and buttons that say what they do. The help follows.
- On a Mac, the first screen has one button. The list of the folders shows how many photos each one has, and only speaks when there is something to say.
- On a Mac, the search is in every tab. The panel starts with the photo, its caption and its date; the stars and the file come last.
- On a Mac, a new album is made in the sidebar, and named there (`⌘N`). To rename a photo, click its name in the panel. New shortcuts: `⌘R` turns a photo, `⇧⌘E` exports, `⌃⌘R` renames. To refresh a folder, use the menu.
- On a Mac, **File > Back Up…** starts the first backup as soon as a disk is chosen. Each way to restore has its own line.
- On a Mac, a new version is told in the sidebar, without an alert.
- On a Mac, the answers of the family are opened from **Photo > Read Answers…**, without choosing a photo first.

### Added

- **Photos that still have the name of a camera**, such as `IMG_0412.jpg`, are in "To do": one click gives them the name of their folder, and a name that you chose stays.
- On a Mac, **Text size** in the settings changes the whole window.

### Fixed

- **Dates the way people write them**: "Noël 1985", "dimanche 12 juillet 1978", "12 juillet 78", "début 1970", "entre 1970 et 1975". An impossible day is refused.
- Another date takes away the note of the previous one: a caption no longer says both "Été 1974" and "Vers 1962".
- On Windows, the button that saves several photos stays in view, one Undo is left instead of three, and a folder without subfolders no longer asks to sort its photos.
- On Windows, a photo that an antivirus or the Explorer is reading is saved a moment later, instead of being refused.
- A text typed while Verso reads the folder again is never replaced by the one before.
- On a Mac, Undo then Redo, quickly, keeps the same photos chosen.
- The messages say "your original files" and name the setting that protects them.
- On a Mac, the list follows a change of language, and Organization announces no number while the numbers are off.
- On a Mac, a search that answers after the window is closed no longer stops Verso.
- On a Mac, Organization showed a spinner without end in some folders, and the first letter of a search was lost.
- A place that Verso does not know takes away the position of the previous one.

### Removed

- On a Mac, the High Contrast setting of Verso: the app follows the one of macOS.

## [1.59.0] - 2027-01-01

### Added

- **Undo and Redo also bring back albums and watched folders**: a new, renamed or deleted album, photos added or removed, and a folder that is no longer watched. They always revert the latest action, whatever it was, and the menu says which one: "Undo Rename", "Undo New Album".

### Fixed

- **A name that you give in the Finder, or in the file explorer of Windows, stays.** Verso follows the folder or the photo with its albums, its unsaved text and its history, also while it is on pause or closed. Before, renaming a folder gave a number to all of its photos.
- One deleted photo no longer stops the undo of the others.
- On a Mac, an album keeps a photo whose accents were written by Windows when that photo gets another name.
- Named faces follow a photo that you rotate.
- Another town takes away the museum or the address of the previous one.
- Names typed for several photos are added to the people of each photo. On Windows, this is also true for one photo, and an emptied field of the large view now removes the names.
- A person that you remove from a photo is also removed from their face.
- Ordinary keywords are no longer shown as people.
- A video has the date of its camera. A date made of zeros is no longer a date. A date that only the XMP part of a photo has is read on a Mac too.
- Photos that were already in the folder keep their name, also with more than 500 subfolders.
- A cropped or restored copy, or a part of a scan, keeps the name that Verso announces.
- The files of one shot, such as RAW and JPEG or a Live Photo, get the same number.
- The count of an album only has the photos that are still there.
- A photo sorted by itself in a subfolder can be undone. So can the capital of a folder.
- Quitting waits for the change that is being written in the photos. After a power cut, Verso removes the unfinished copies.
- The backup names the shortcuts that it does not follow, and keeps both `A.jpg` and `a.jpg`.

## [1.58.0] - 2027-01-01

### Added

- **The logo follows the color of Verso** while it is open: in the Dock and in "About Verso" on a Mac; on Windows, in the title bar, in the taskbar and near the clock. It changes at once, without a restart, and a text that is not saved yet stays. With "System", it follows the color of the Mac, also when that one changes. The file of the app and its shortcuts keep the rose logo.

## [1.57.1] - 2027-01-01

### Changed

- **The icon of Verso** has the year 1985 under the handwriting, and the photo has the white border of an old print.

### Fixed

- On a busy Mac, stopping the copies to share could still make one or two more. They now stop after the current photo.

## [1.57.0] - 2027-01-01

### Added

- **Choose the color of Verso** in the settings, on a Mac and on Windows: blue, purple, pink, red, orange, yellow, green or graphite, with the row of discs of System Settings. Buttons, selections, switches and icons change at once. On a Mac, "System" follows the color of the Mac, as before. Windows starts with the rose of Verso.
- On Windows, every color is darkened where needed, so that each text stays readable, light and dark.

## [1.56.0] - 2027-01-01

### Added

- **Describe a photo**, on a Mac and on Windows: Verso proposes one sentence, in French or English, with the names and the place that the photo already has. You use it, add it after the caption that is there, or ignore it. Nothing is written without you.
- This needs an open model, Qwen3.5-4B, which takes 3.4 GB. Verso asks before it downloads it from Hugging Face, continues after an interruption, and removes it from the settings. Your photos stay on your computer.
- A sentence with a name or a number that the photo does not have is refused, and the date is left to its own field.

## [1.55.0] - 2027-01-01

### Added

- **Tell the story of a photo on Windows**: speak, and Verso writes the text, the date, the place and the people, without any connection. Your voice stays beside the photo, as on a Mac. French and English.

### Changed

- **A story completes what the photo already says**, on both systems. It is added to the caption, without the sentences that are already there, and you can keep only the story or only the old caption. When you say another date or another place than the photo has, Verso asks before it replaces it.

### Fixed

- On a Mac, naming someone in a story removed the people that the photo already had, once saved.

## [1.54.0] - 2027-01-01

### Added

- **See each copy in large before a merge**: click a picture, then the arrows go to the other copies in the same place, so that what is different stands out. On a Mac, Quick Look does it.
- A merge says "Exact copy" when the pictures are the same, point by point, even if their files are not.
- The place search goes to OpenStreetMap only when the person asks for it. While they type, Verso looks in the towns that it knows without a connection, and it now says when OpenStreetMap did not answer.

### Changed

- **A new icon**: the back of a print, with its handwriting, and a corner that shows the photo.
- A date that is only a year stays a year: "1985", no longer "January 1, 1985", in the grid, the merge, the captions and the PDF album.
- "Sharpness 88/100" is replaced by "the sharpest", on the one copy that stands out.
- On Windows, the texts count properly ("1 photo", "2 photos", no more "photo(s)"), large numbers are separated ("12,345"), and technical words such as EXIF, OCR or index are gone from the screens.
- On Windows, small icons say which details a photo already has (date, place, people, story), instead of green and grey dots that needed good color vision.
- On Windows, the places that were found are written in full, so that two with the same name can be told apart.

### Fixed

- "1985" no longer contradicts "July 14, 1985" in a merge: the fuller date stays.
- On a Mac, a text that is not saved could keep the former name of a photo that was just renamed.
- On Windows, screen readers now know the language of the app.

## [1.53.0] - 2027-01-01

### Added

- **Merge the photos that look the same**, on a Mac and on Windows, one group or all of them at once. The best one stays and receives what is written in the others: date, place, people, caption, stars and voice. The others go to the trash, and one undo brings everything back.
- Photos that only look alike are not copies: when something moved in the picture, or when the camera wrote another time, Verso says so and leaves their group unchecked.
- When two copies contradict each other, such as 1985 and 1987, Verso asks which one is right. The groups that wait for an answer are left as they are.

### Changed

- The best original is now the largest photo first, then the one without loss (TIFF, PNG, RAW), then the sharpest. A small PNG, such as a screenshot, no longer comes before a large JPEG.
- A copy only leaves once its details are written in the photo that stays. A photo that cannot be read blocks its group.
- A new version is announced once its installer is ready, and the **Download** button gets the installer itself.

### Fixed

- On Windows, the **Download** button of a new version did nothing. It now opens the browser.
- A new version was announced some minutes before its files were there: the page had nothing to download.

## [1.52.0] - 2027-01-01

### Added

- **Sort the photos that look the same, on Windows too**: choose which ones to keep in the overview. The best original is already checked, Verso tells what is written only in a photo that would go away, and the others go to the Recycle Bin, where Ctrl+Z finds them.

### Changed

- What is written in each copy now comes from the common core: a Mac and a PC warn about the same details. The full place counts, not only its most precise name.

### Fixed

- On Windows, the panel of the recent activity still said "tu" in French.

## [1.51.1] - 2027-01-01

### Fixed

- On Windows, the details of the photos are no longer lost when they arrive before the list of their folder. The photos then looked undated until the folder changed.

## [1.51.0] - 2027-01-01

### Added

- **Redo.** An action that was undone can be done again, whether it renamed, moved or edited photos, or put them in the trash: ⇧⌘Z on a Mac, Ctrl+Y or Ctrl+Shift+Z on Windows.
- **Print photos, on a Mac**: File > Print… (⌘P), or the menu of a photo. Put 1, 2 or 4 photos on a page.
- **A help window in the app, on a Mac** (⌘?), in French and in English. Its pages also answer the search field of the Help menu. "Report a Problem on GitHub…" is now a separate command.
- **Sort the photos in double, on a Mac**: choose which ones to keep in the overview. The best original is already checked, Verso tells when a detail is written only in a photo that would go away, and the others go to the trash, where an undo finds them.

### Changed

- On Windows, Verso now speaks to you with "vous" in French, as on a Mac.
- The Windows interface no longer has anything that was only for the Mac.

### Fixed

- A change made while Verso still reads a large folder stays on the screen. An older reading could end after it and hide it for a while: a person who was just named was asked about again. The photo itself always had the change.
- A photo that is no longer a favorite has its stars from before again. They were lost.
- On a Mac, Verso stays in the menu bar when it starts with the session, in place of opening its window.

## [1.50.0] - 2027-01-01

### Changed

- **The Mac app is now entirely made by macOS itself: no web page is left in it.** The last dialogs are sheets of the window: rename, move, albums, export, crop and straighten, colors, faces, "Who is it?" and its answers, sorting the photos of a folder, and joining series. So are the first screen, before any folder, and the search for a new version.
  - After you add a folder, one sheet offers everything that can be tidied, in place of up to three dialogs in a row.
  - An export shows how far it is, and can be stopped.
  - Verso opens with the folder and the tab of the last time.
  - After a photo goes to the trash, the next one is chosen.
  - A photo that changes its name stays chosen, also after "Undo".
  - The menus no longer act on the window while a sheet asks for an answer.
- Windows keeps its interface, without what was only for the Mac.
- The message about a new version only opens a page of the Verso project.

## [1.49.0] - 2026-12-31

### Changed

- **On a Mac, the Organization screen is now made by macOS itself**, no longer by a web page. Every screen of a folder is now native; some dialogs are still web pages.
  - The subfolders are in a table: sort it with its headings, search it from the toolbar, and use the keyboard and the right click.
  - The panel shows the names of the chosen subfolder and of the whole folder, or the recent activity, where each photo can take its old name back.
  - The number of photos without a number opens exactly those photos in the Photos screen. It replaces the grid of photos that this screen had.
- On a Mac, "New Subfolder" works from every screen of a folder.

### Fixed

- Pausing a subfolder or changing its counter could freeze its automatic name, which then no longer followed the folder or its photos. It now stays automatic.

## [1.48.0] - 2026-12-31

### Changed

- **On a Mac, the map of the overview is now the map of Apple**, in place of a drawing. "Enlarge the Map" opens it in large, to move it and to zoom in to a street.
  - It needs an internet connection. Apple receives the region that the map shows, never your photos.
  - Windows keeps its offline drawing.

### Fixed

- On a Mac, a sheet opened from the overview, such as the birth years, closed by itself when the folder became empty or could no longer be read. It now stays until you close it or choose another folder.

## [1.47.0] - 2026-12-31

### Added

- **On a Mac, the overview of a folder is now made by macOS itself**, no longer by a web page: what is missing, the list "To do" and its tools, the people, the dates, the places and the look-alikes.
  - A click on a person, a year, a place or a missing detail opens these photos in the Photos screen, with the panel, the large view and the menus. The button at the top left goes back.
  - A chart shows how many photos each year or each decade has.
  - The names of the places are on the map.
  - The Folder menu can also make a PDF album of the photos on the screen.
- One undo takes back everything that one answer wrote, such as the printed dates of a whole folder.

### Changed

- On a Mac, Verso reads the Contacts app only after a click on "Look" in the birth years, no longer as soon as the list opens.
- On a Mac, the recent activity is only beside the Organization screen.

### Fixed

- A text typed while its photo was being renamed could stay with the old name, and disappear from the photo. It now always follows it, also when the rename is undone.
- On a Mac, a text typed for several photos could go to only some of them when one was renamed. It now stays with all of them.
- On a Mac, a photo opened in large as soon as it arrived can now be enlarged as far as the others.

## [1.46.0] - 2026-12-31

### Added

- **On a Mac, one photo in large is now shown by macOS itself**, no longer by a web page. It takes the place of the other photos, and the same panel stays beside it.
  - Two fingers on the trackpad enlarge the photo and go to the next one. The bar below has the zoom, and Verso reads more details of the file when a photo is enlarged.
  - Videos play in the window.
  - The title of the window gives the name, the date and the place of the photo. Without the panel, its story is below it.
  - The View menu can hide the names on the faces and play the slideshow, which keeps the screen on.

### Changed

- When the open photo is moved or put in the trash, the next one takes its place.

## [1.45.0] - 2026-12-31

### Added

- **On a Mac, the panel that describes the photos is now made by macOS itself**, no longer by a web page: the date, the place, the people, the story, the stars, the voice, the suggestions and the faces to identify.
  - Its width changes with the mouse, and Verso remembers if it is hidden.
  - A calendar helps to choose a day. The dates that are typed, such as "July 1978" or "around 1965", work as before.
  - The people and the story of a photo are in their fields, ready to be corrected. An emptied field removes them from the photo.
  - The photos that support an estimated period open in Quick Look.
  - The Photo menu can also identify faces, restore the colors and split a scan.
- The core keeps the texts that are not saved yet. They stay after the app closes, and the Mac panel and the large view of a photo show the same ones.

### Fixed

- When one of several chosen photos was renamed, the text that waited for them was kept for the others only.
- A period that was refused for a photo no longer comes back.

## [1.44.2] - 2026-12-31

### Changed

- The rules that read what you type, and those that make the suggestions, moved from the web interface to the shared core. The Mac app and the Windows app now give the same answers, and the native screens of the Mac can use them.
- A date that Verso cannot read blocks "Apply", in place of being left out while the rest is saved.
- The places of OpenStreetMap are asked by the core only. The window of the Windows app can no longer reach that site by itself.

### Fixed

- An approximate date, such as "around 1962", no longer replaces the caption of a photo. The note is added after the caption.

## [1.44.1] - 2026-12-31

### Changed

- On a Mac, the icon of the menu bar is now a symbol of Apple, which macOS dims while Verso is paused. Before, it was drawn by Verso.

### Tests

- Every icon of the native Mac screens is a symbol of Apple, in one list (`Symbol.swift`). A test compares the list with the one of macOS, and checks that each symbol exists on macOS 14.
- `npm run hygiene` refuses a new web page in the Mac app, and an icon that is not a symbol of Apple. It counts the files that still use a web page: 5.

## [1.44.0] - 2026-12-31

### Added

- **On a Mac, the photos are now shown by macOS itself**, no longer by a web page. This is the first screen of the native interface.
  - Drag photos to the Finder, to Mail or to any other app. Drag them to an album of the sidebar to add them, or to a folder to move them.
  - Copy the chosen photos with Command-C, and share them from the menu of a right click.
  - Quick Look shows all the chosen photos, and the arrows go from photo to photo.
  - A click on the heading of a list sorts it. The columns can be moved and resized.
  - The size of the pictures changes with two fingers on the trackpad, with Command-Plus and Command-Minus, or below the photos.
  - VoiceOver says the name, the date, the place, the people and the stars of each photo, and if it is chosen.
- The search is in the toolbar. On macOS 15 and later, it proposes the people, the places and the dates of the folder. "Save…" keeps a search as a smart album.
- The Photo menu can also show photos in the Finder, export copies, send them to Apple Photos and remove them from an album. The View menu has the filters and the orders, with the number of photos of each.
- What just happened is written below the photos. An error is a window of macOS.

### Changed

- On a Mac, the Photos screen has a grid and a list. The columns and the gallery are gone: the large view and Quick Look do the same.
- On a Mac, "Scan Now" and "Undo" are no longer in the toolbar. They stay in the menus, with Command-R and Command-Z, and "Customize Toolbar…" can put them back.
- Without folders, a list sorted by name follows the names of the photos. Before, it followed the folders first. This is the same on Windows.

## [1.43.2] - 2026-12-31

### Fixed

- **"Originals protected" is only shown when it is true.** When the disk refused to save this setting, Verso showed the protection as on, and it was gone at the next start. Verso now refuses and says why.
- A search for a thing no longer finds a word that only contains it. "Cat" does not find a cathedral anymore.
- "Find faces" and "Group N photos" keep working while Verso reads the photos again. Before, a quick click could do nothing.
- When its engine does not answer, Verso says so. Before, the window could show an invented folder named "Collections".

### Changed

- The search, the filters and the order of the photos are now in the shared engine, the same for the Mac and Windows. A search in 10,000 photos takes about 0.14 second on a Mac.
- The Mac app will get its own native interface, without any web page, one screen at a time. The decision is in `docs/adr/0004-native-mac-interface.md`.

### Tests

- **No test answers in place of Verso anymore.** The tests of the interface run the real engine on real photos, on a Mac and on Windows. What needs a system window, such as the choice of a folder, is tried by hand.

## [1.43.1] - 2026-12-31

### Fixed

- **A text that you typed stays with its photo.** Before, a date typed for one photo and not saved went to the next photo you chose, or was lost when you changed tab, went to the next photo in large, or closed the window.
  - A small pencil on a photo says that its text is not saved yet. The text is there when you come back, even after Verso was closed, and it follows the photo when its name changes.
  - A text typed for several photos waits for all of them. Verso offers to choose them again.
  - "Discard" takes the text away.
- The answers of the family and the faces ask before they close with changes that would be lost.
- On a Mac, Copy (Command-C) works in the text fields.
- "Clear" only empties the list of the recent activity. Before, it also took away the undo, and what helps Verso to restore photos from a backup.
- An export that misses some photos says how many, and why. Before, it only said that it was done.
- The export window has no more empty spaces between its lines.
- **Every text is readable, light and dark.** Texts, icons and buttons have a contrast of at least 4.5 to 1, or 3 to 1 for icons and large texts, with every accent colour of macOS and on Windows. The button that deletes stayed hard to read in the dark, and lost its colour under the pointer.
- Colours change at once between light and dark. Before, a hidden window could keep a white field in the dark until it was drawn again.
- Verso follows the "Increase contrast" setting of the system at once, without a restart.
- On a Mac where the precise text reader of macOS does not run, such as a virtual one, Verso reads the printed dates with the fast one. Before, it found none and said nothing.
- **On a Mac, the window has the look of the current macOS.** The app was marked as made for macOS 14, so macOS gave it the look of that time. It still works from macOS 14.

### Not covered yet

- A text that is not saved does not follow its photo when a whole folder changes its name.

## [1.43.0] - 2026-12-31

### Added

- **The photos to date or to locate first.** A new row of the list "To do" shows up to 5 photos where one answer helps the most: one for each big event where no photo has a date, or where none has a place.
  - Verso shows the photo that is the easiest to recognize: the one with the most people you named, then with the most faces. A blurred photo is left aside when the event has a sharp one.
  - The other photos of the event are under it. Click one to see it large and to answer for it instead.
  - Verso only asks for what is missing: "When?", "Where?", or both.
  - After your answer, the window "Same event" opens. Nothing is written in the other photos before you agree. Then the next photo comes by itself.
  - "I don't know" goes to the next photo, and Verso does not ask about this event again.
- When no event is clear, or when each one already has a date and a place, the row does not appear.

### Fixed

- The events of a folder are read again when a photo receives a date, as they already were for a place.

## [1.42.0] - 2026-12-31

### Changed

- **One list, "To do", in the overview of a folder.** Printed dates, events, faces, birth years and suggestions each had their own section, one under the other. They are now the rows of one list, with a photo, a sentence and a button. A click opens the tool under the row, one at a time.
  - Impossible dates come first. Then come the answers that serve many photos, the one that serves the most photos first. Then the suggestions (dates, places, captions), then the touch-ups (photos to turn, faded colors).
  - The list shows 5 rows, then "Show all". A row with nothing left disappears.
  - Once you have opened a row, the order does not move while you work in this folder.
- **The summary shows what is missing.** Four figures tell how many photos have a date, a place, people and a story (new). A click shows the photos that have none.
- Portraits, years, places, decades, the map and the duplicates are together under "Explore".

### Added

- **Birth years stay in the list as long as someone has none**, before you let Verso read your contacts, after a refusal, and on Windows. You can look in Contacts, import a file, write the year yourself, or answer "I don't know" for one person.
- The button that accepts all the safe suggestions tells how many faces it includes.

## [1.41.0] - 2026-12-31

### Added

- **The years of a place, for information.** An undated photo of the chalet now shows the dated photos of the same chalet in other folders, such as "5 dated photos of the same place (Chalet, Magog), mostly between 1974 and 1979". You can open each of them.
- Verso stays silent when the place was visited over a whole life, when fewer than 3 dated photos show it, or when only the city is known.

### Not measured

- This clue never changes the proposed period. Our public photos have almost no position, so nobody knows yet how often it is right.

## [1.40.0] - 2026-12-31

### Added

- **The place of an event, for each of its photos.** When photos of an event have a place, Verso proposes it to the ones that have none, in the window of the event and in the "Where" card of a single photo. You confirm before anything is written, and a place that exists is never replaced.
- **Two different places are never decided for you.** Verso shows them all, and none is selected. Before, it took the most common one without a word.
- **"Magog" and "Chalet, Magog" are not a conflict.** Only what they share, "Magog", is proposed, and the closer place stays one click away. Two positions within 200 m are one place. A position is given only when all the photos agree with it.
- **A confirmed event can be completed later.** Add a place to one of its photos, and the overview of the folder proposes it to the others.

### Changed

- Verso now remembers if you confirmed an event or refused it. A confirmed event also helps to date its photos, as it did before your answer. For the events that you answered with an older version, both answers look the same, so Verso stays silent about them.
- The place of the photo beside is only proposed when the event says nothing. It now fills the city, the province and the country in their own fields.
- A film roll with two different places no longer gives the first one to all its photos.

### Fixed

- On a Mac, a window whose content grew after it opened could stay cut, with its buttons out of sight. It now follows its content.

### Not measured

- The public photos of our studies have no position, so nobody measured how often the place of a group is right. That is why it always waits for you.

## [1.39.0] - 2026-12-31

### Added

- **Birth years from your contacts.** A birth year helps to date a photo. Verso now looks for it in the contacts of the people who are named in your photos.
  - The overview of a folder lists them, to confirm together. If two contacts have the same name, you choose the year. If a photo of this person is older than the birth, the line is not selected.
  - In the clues for the year of a photo, the field is filled in advance, with the name of the contact.
  - Nothing counts before you confirm it, and a year that you gave is never replaced.
- A person is found by their name or their nickname. On a Mac, the family of your own card in Contacts is used too: "Mom" or "Maman" finds the contact who is your mother.
- Files from Google, Outlook or another service (vCard, CSV) give the birth years too, also in a column named "Anniversaire" or "Date de naissance". Import your file again to add them to the contacts that Verso already knows.
- A birthday without its year is ignored, even when Apple writes 1604 in its place. A year of two digits is ignored too: `52` can be 1952 or 2052.

### Privacy

- Only the year is kept, on your computer. The contacts of the Mac are read when they are needed and never copied. macOS asks for them only after you click.

### Not measured

- It was tried on a Mac with made-up contacts, in files written by Apple's own tool. The family of the card in Contacts is only checked by automatic tests, and nothing was tried on a real PC.

## [1.38.0] - 2026-12-31

### Added

- **One answer for all the printed dates of a folder.** When at least three photos of a folder have a printed date and no other date, Verso asks if these dates can be trusted.
  - **Yes** shows them grouped by date, with what is printed (`30 7 '95`). Everything is saved in one action, and one undo takes it back. A date that looks wrong comes first and is left out: far from the others, before a birth, after a death.
  - **No** hides the printed dates of this folder, not those of its subfolders.
  - **One by one** proposes each photo alone, never in the button that accepts everything.
  - The answer can be changed, and follows the folder when it is renamed in Verso. With one or two printed dates, a folder keeps its usual suggestions.
- **`5 7 94` is no longer guessed.** If another photo of the folder shows `5 23 94`, the month comes first. If nothing tells it, Verso asks once. If two cameras print in two ways, each unclear date waits for you. An apostrophe still marks the year: `'94 5 7` is May 7, 1994.
- In the clues for the year of a photo, a photo whose date is printed on it says so.

### Fixed

- Dates with the month first, such as `5 23 94`, were never read, on Mac and Windows. The photos where no date was found are read once more, in the background, without a new analysis of the faces.

### Not measured

- The question was tried on a Mac with drawn photos. How often a printed date is read correctly on real prints is not measured yet, and nothing was tried on a real PC.

## [1.37.1] - 2026-12-31

### Fixed

- **On Windows, the portraits show the face again.** Verso kept the corner of a face where it should have kept its middle, so a portrait was cut beside the face, and the colors of the clothes were read at the wrong place. The photos are read once more, in the background, and the names that you gave stay. The place of a face that was saved in a photo with 1.37.0 stays a little to the side, and its name still goes to the right face. A person that you had refused with 1.37.0 may be proposed once more.
- A year to come is never read on a printed date. The limit was the year 2029.
- On a Mac, `'14 8 12` printed on a photo is read as August 12, 2014, like on Windows, and not as August 14, 2012: the apostrophe marks the year.

### Measured

- Other settings for the years of a face were tried on public photos of 60 new people. On Windows, the periods were right for 91 % instead of 79 %, but Verso answered less often, and the rule written before the test was not met. Nothing changes. On a Mac, the periods of 1.37.0 are right for 85 % of the adults.

## [1.37.0] - 2026-12-30

### Added

- **Windows now groups the photos of one event much better.** Verso compares places with SigLIP 2, an open model that comes with the installer and runs on the computer. On public photos of 40 photographers, kept in order, it finds 22 % of the links between photos of one event instead of 1 %, and 5 % of the links are wrong instead of 11 %. A Mac finds 30 %. When the photos of a folder are not in order, Verso says so and proposes nothing.
- On Windows, Verso points out snow in a photo without a date: "Snow is visible (cold season)". The months are added only when the photo has a place, because they are not the same in the two halves of the world. It never changes the years. Of 97 photos where it saw snow, 95 were taken in these months.

### Changed

- On Windows, the photos are read once more, in the background. The faces, the names and your answers stay. The installer is about 75 MB larger.
- Each Windows installer is now installed and started on a computer of GitHub before it is offered: Verso has to read a photo there with its own files.

### Not measured

- **People and events on Windows were not tried on a real PC yet.** The installers were only started on a computer of GitHub. If something is slow or looks wrong, please open an issue.
- Speed and memory on a PC. On a Mac, SigLIP 2 reads a photo in about 40 milliseconds and Verso then takes about 250 MB.

## [1.36.0] - 2026-12-30

Never offered alone: these changes came out with 1.37.0.

### Added

- **Windows now recognizes people.** Verso finds faces with YuNet and compares them with AuraFace, two open models that come with the installer and run on the computer. Before, it compared colors, and two photos of one person were almost never matched. On public photos of 60 people, with 1 wrong pair in 1,000, it finds 79 % of the pairs of photos of one person instead of 1.5 %. With 20 years or more between two photos, it finds 48 %: Verso proposes, and you decide.
- On Windows, a photo scanned on its side is noticed by the place of the eyes and the mouth. Of 429 upright photos, 3 would be turned for nothing.
- On Windows, you can add a face model of your own. The settings show which model is used, and say when a file is not the expected one.

### Changed

- On Windows, the photos are analyzed once more, in the background. The names that you gave stay. The installer is larger, because the models come with it.

### Security

- ONNX Runtime, which runs these models, can send a message to Microsoft when it starts. Verso prevents it before it starts.

### Not measured

- Speed and memory on a PC, and the year of photos without a date with these faces.

## [1.35.0] - 2026-12-30

### Added

- **One dated photo now helps its whole event.** For a photo without a date, Verso looks at the group that **Same event** would propose. When another photo of this group has a date, its year counts, and Verso shows that photo.
- **Births and deaths.** You can also enter the year when someone died, if you know it. For someone in the photo, both years are firm limits. For someone in another photo of the same event, they only make the other years less likely, because a group can be wrong. A date after the death of someone in the photo is listed with the impossible dates.
- On a Mac, Verso points out a Christmas tree or decoration, or a carved pumpkin, and says which time of the year it suggests. It never changes the years. There were too few of these photos to confirm how often this is right: 13 of 13 for Christmas, 2 of 2 for Halloween.

### Measured

- On public photos of 44 people who did not serve to choose the settings, spread over 45 years, with 10 % or 30 % of the photos dated: a Mac gives a period of 10 years or less that holds the true year for 19 % of the photos instead of 13 %, and 9 % of its answers are wrong instead of 12 %. On Windows, 8.9 % instead of 8.3 %, and 19 % wrong instead of 20 %. The gain comes from folders that kept their order. Nobody was named in these photos, so births and deaths were not measured.
- Snow is not used as a sign of winter: it was right each time, but on photos of only two people, which is too few to trust.

## [1.34.0] - 2026-12-30

### Changed

- On a Mac, **Same event** finds more of the photos that go together when a folder kept its order, even without any date. Verso now sees where the place changes from one photo to the next. On public photos of 44 people who did not serve to learn, it finds 34 % of the links instead of 20 %, and about one link in ten is wrong, as before. The photos were not scans of prints. When the folder is only mostly in order, nothing clear is gained. Folders where most photos have a date are grouped as before, and so is everything on Windows.
- When the order of a folder does not help, Verso proposes no group and says why: the photos are mixed, or they all come from one event. It cannot tell which. Before, it proposed a few groups there, and 16 % of the links were wrong on 125 people.
- Verso looks once more at the photos that it already analyzed. This takes a few seconds for 100 photos, in the background, and what it knew stays.

### Fixed

- On a Mac, a folder or a photo with an accent in its name, such as `Noël`, could get no suggestion when the name came from another system or program: an accent can be written in two ways that look the same. Verso also analyzed these photos again at each launch.

## [1.33.0] - 2026-12-29

### Changed

- The period proposed for a photo without a date is now honest when it comes from a face. We checked it on public photos of real people, taken over decades. The period held the true year only 59 % of the time on a Mac and 39 % on Windows. It now does so 85 % and 77 % of the time, on people who did not serve to choose the settings, and Verso answers for 8 photos out of 10 instead of 5. In return the period is longer: often about 30 years, and up to 40. Another clue, such as the same scene or a birth year, can make it shorter.
- A folder no longer counts as a clue for the date when its photos come from many different years.

### Corrected

- The figures of **Same event** in 1.32.1 were still too good. On 18 new photographers, 10 % of the links are wrong and 13 % are found when the photos are in order; when they are mixed, 20 % are wrong and 4 % are found. We tried a new way to group the photos. It found more links but too many were wrong, so it is not in this version. `docs/measurements.md` gives the details.

## [1.32.1] - 2026-12-29

### Fixed

- On a Mac, the analysis of a large folder could stop for good, without a message. Reading the text of several photos at once can block the text recognition of macOS, so Verso now reads one photo at a time, which is also a little faster. If a photo still gets no answer, Verso stops waiting for it and tries again at the next analysis.

### Corrected

- The figures given for **Same event** in 1.32.0 were too optimistic: some photographers had served both to choose the settings and to check them, and several photographers were mixed in one collection. On the photos of 14 other photographers, each one alone, 1.32.0 makes fewer mistakes than 1.31.0 (0.8 % of wrong links instead of 7.7 % when the photos are in order) but finds few of the links: 16 % in order, and 1 % when the photos are out of order, less than 1.31.0 (6 %).

## [1.32.0] - 2026-12-29

### Changed

- **Same event** recognizes events better. Verso now compares each photo with what it usually looks like: a flower looks like every other flower, so this counts for less. A group of a few photos must also suit each other better, and a photo that was cut differently stays with the others. On public photos of 25 events that did not serve to choose the settings, wrong links between photos went from 17 % to 5 %, and the links found from 58 % to 70 %. When the photos are out of order, wrong links went from 20 % to 7 %, but Verso finds slightly fewer links. (These figures were too optimistic: see 1.32.1.)

## [1.31.0] - 2026-12-29

### Added

- **Same event**: the overview of a folder shows the photos that seem to come from the same moment, because of the scene, the clothes, the paper of the prints, the day and their place in the folder. You check them, take out the wrong ones, then put them in an album. The date and the place that some of them have can go to those without. One undo takes back the date and the place, and the files do not move. Verso does not propose again what you accepted or refused.

### Changed

- Verso looks once more at the photos that it already analyzed, for their clothes and their paper. It does so in the background, and what it knew stays.

## [1.30.0] - 2026-12-29

### Added

- **Crop and Straighten**: choose what to keep of a photo and level its horizon, with free or usual proportions. Open it from the inspector, the menu of a photo or, on a Mac, with Command-K. Verso always saves a copy: the original does not change. The copy keeps the date, the place, the caption and the colors. The names stay on the right faces, and a person whose face was cut off is not named in the copy.

### Fixed

- On Windows, copies of photos with wide colors keep these colors, instead of looking dull in other programs.

## [1.29.0] - 2026-12-29

### Changed

- **Bring back albums and settings** also brings back the preferences, such as the appearance, the text size and the protection of the originals, and the history of names. On a new computer, the renames done on the old one can be undone. A preference that you already changed stays.
- Verso compares every missing photo with the ones you have, not only the first 500. Photos whose date already gives the answer are not opened, so the search stays short.

## [1.28.0] - 2026-12-29

### Added

- **Bring back albums and settings**: the restore screen brings back the albums, the birth years and the settings of the folders from the backup, even on a new computer. After you copy everything to a folder, the albums find their photos there. Only what is missing is added.

### Changed

- When another photo took the place of a lost one, for example because a camera used the same name again, Verso now offers the lost photo. It comes back beside the other one, with a number, its voice and its `.xmp` file.
- A photo that another program renamed and changed is not called missing anymore. Verso shows it apart, with the photo it looks like, and does not select it for you.
- Each computer keeps its own settings in the backup. A new computer that continues a backup does not replace the albums of the old one.

## [1.27.0] - 2026-12-28

### Changed

- **Who is it?** accepts up to 500 photos at a time. Verso makes one questionnaire for every 50 photos, so that each one still goes through email.
- The answers can be read on another computer that has the same photos, even when they have other names or folders there. The saved answers and the PDF are enough. For answers pasted from a message, open the page or the PDF that you sent once.
- A photo that another program moved or renamed still gets its answers, when Verso recognizes it without doubt.

## [1.26.0] - 2026-12-28

### Added

- **Restore from the backup**: Verso finds the photos that are not in your folders anymore, since the last backup or before, and puts back the ones you choose. Nothing is replaced, and every restored photo is compared with its copy. A photo that was only renamed or moved is not counted as missing.
- **Copy everything to a folder**: on a new computer, choose the backup disk and Verso copies the photos of the last backup to a folder. You can stop and continue later.
- **Open earlier versions**: a button opens the folder with the versions that were replaced.

## [1.25.0] - 2026-12-28

### Added

- **To complete**: the overview of a folder lists what is missing, with the number of photos: impossible dates, people, dates, places and stories. A click opens these photos, and each one leaves the list once it is done.
- **Impossible dates**: Verso finds photos dated in the future, before photography, on a day that does not exist, or before someone in the photo was born. It says why, and lets you correct the date or the birth year.

## [1.24.0] - 2026-12-28

### Added

- **Who is it?**: ask your family about photos. Verso makes a page to fill in a browser, on a computer or a phone, and a PDF to print or to fill on screen, with a number on every face without a name.
- Verso reads the answers back from the file, the PDF or a pasted message. You check them, then they go into the photos: faces, people, date, place and story. One undo reverts all of them.
- Nothing that a photo already says is replaced without asking. A renamed or moved photo still gets its answers.

### Fixed

- A backup whose disk left while Verso was making a folder could make the backup folder again at the same place, then report photos as not copied.

## [1.23.0] - 2026-12-28

### Added

- **Contacts of Google, Outlook and others**: choose the file that they export (vCard or CSV) in the settings, and Verso suggests these names in your photos. It works on the Mac, beside Apple Contacts, and on Windows. Verso keeps only the names, and can forget them.

## [1.22.0] - 2026-12-28

### Added

- **Automatic backup**: after the first one, a backup starts when its disk is connected, then once a day. It never writes on another disk that takes the same place.
- **Photos that are only in iCloud or OneDrive** can be included in the backup. Verso downloads them one at a time, then frees the space again.
- Verso says when an automatic backup could not finish, when photos may be damaged, and when the last backup is more than 30 days old.
- On the Mac, ejecting the disk stops the backup, which continues when the disk comes back.

### Changed

- The folders for earlier versions have the local date and time.

## [1.21.0] - 2026-12-28

### Added

- **Backup on another disk**, in the Protection settings, on the Mac and on Windows. Verso keeps a second copy of the watched folders, reads every copy again and compares it with the original. Later runs only copy what changed, and a renamed or moved photo is not copied again.
- Nothing is ever deleted in a backup: replaced copies and copies of deleted photos go to a folder for earlier versions.
- **Check Every Copy** makes damaged copies again and reports photos whose content changed by itself, which a failing disk can cause.
- A backup can be stopped, and continues from there the next time. Verso says when the disk is full, not connected, or the same as the one that holds the photos.

### Changed

- On the Mac, the shared core also recognizes files that are only in iCloud.

## [1.20.0] - 2026-12-28

### Added

- When a person tells the story of a photo on the Mac, their voice stays beside the photo as an ordinary sound file (`Chalet-1.jpg` and `Chalet-1.m4a`). It follows the photo when Verso renames it, moves it, puts it in the trash or restores it.
- The side panel plays the voice and can put it in the trash, on the Mac and on Windows. The photo does not change.

### Changed

- Choosing another photo while telling a story stops the recording, which stays with the photo it is about.

## [1.19.1] - 2026-12-28

### Fixed

- Verso no longer announces an update that is already installed: a release now has the version written in the app. Releases 1.18.0 and 1.19.0 said 1.17.1 and 1.17.2 inside.

## [1.19.0] - 2026-12-28

### Changed

- On Windows, "Open with" shows each program with its icon and puts the default one first, like Explorer. Its last choice has the words of Windows: "Choose another app".

## [1.18.0] - 2026-12-28

### Changed

- "Open With" is a submenu, like in the Finder: the default app first, the others by name with their icons on the Mac, then "Other…". One click opens the photos, without a window in between.
- The menu bar of the Mac has the same submenu under Photo.
- Submenus also work with the arrow keys, and context menus no longer let the text behind them show through.

### Fixed

- When the chosen photos have formats with different default apps, none of these apps is shown as the default for all of them.

## [1.17.0] - 2026-12-28

### Added

- Albums group photos from any watched folder. The files do not move, and an album follows its photos when Verso renames, moves or restores them.
- A search can be saved as a smart album, which shows the matching photos of every watched folder.
- "Send to Apple Photos…" on the Mac adds a copy of the chosen photos with their date, place and favorite, in an album if wanted. From macOS 27, the caption, the stars and the names of the people, as keywords, are sent too. A photo that was already sent is updated instead of added twice.
- The settings of the Mac app have a "Permissions" page: it shows whether Verso can use Photos, Contacts, the microphone and speech recognition, and lets the person request each one.
- When macOS refuses one of them, an alert on the Mac says which one is missing and opens the right page of System Settings.

### Fixed

- The chosen photos stay chosen when files arrive or change in the folder. The list no longer disappears for a moment.

## [1.16.0] - 2026-12-28

### Added

- Verso proposes when an undated photo was probably taken, such as "between 1976 and 1979" or the day of the same event, and shows the photos that support it. Clues come from the same scene, the people seen together, their faces, the folder and the look of the print. Nothing is written until the person accepts and saves.
- The birth year of the people in a photo can be entered to make the proposal more exact.

### Changed

- The day a print was scanned, or a file was last saved by a program, is no longer shown as the date of the photo. These photos are now listed as undated.

## [1.15.0] - 2026-12-28

### Added

- Photos can have 1 to 5 stars, or be favorites, from the panel, the large view, the menus or the keyboard (`0` to `5` and `.`). The stars are saved in the standard field that other photo apps read.
- "Open With…" opens photos in any installed app. Verso shows what that app saved as soon as it is on the disk.
- Photoshop files (`.psd`) are listed, shown and described like the other photos.
- Photos can be sorted by stars, and a filter shows only the favorites.

### Changed

- A photo that another program is still saving is read again as soon as it is free, on Windows.
- The details of a camera RAW photo are written in a `.xmp` file beside it, and the photo itself is not modified. That file follows the photo when it is renamed, moved, exported or put in the trash.

## [1.14.0] - 2026-12-28

### Added

- Photos can be renamed, moved to another folder and put in the trash, from their context menu, the new Photo menu of the Mac or the keyboard. Undo reverts each of these actions.
- Photos sort by name, by date or by last change, and their thumbnails can be larger or smaller.
- The arrow keys move between photos in every view, and Shift extends the selection.
- The large view plays a slideshow, and videos have a play button.

### Changed

- In the photo view, the panel on the right describes the chosen photo instead of the recent activity, so more photos stay visible.
- Several titles are written in plain words.

### Fixed

- The photo list follows an undo at once, even while Verso is paused.
- The list of a folder follows new photos in deep subfolders, and in folders that number their photos directly.
- A photo keeps the exact path of its folder on the Mac.

## [1.13.4] - 2026-12-28

### Fixed

- The photo list follows a photo that is deleted or renamed on the disk in a folder without subfolders.
- On Windows, "photo 2" is listed before "photo 10", and the libraries of other programs are not opened to look for photos.
- A command with a missing or wrong value is refused on the Mac instead of being read as empty.
- The privacy texts name the two uses of the network: the place search and the update check.

### Changed

- The shared core lists photos and knows their extensions. The copy of the Mac app is gone.

## [1.13.3] - 2026-12-28

### Changed

- All dependencies are up to date, and Dependabot groups its small updates.
- Opening another folder never shows the state of the previous one for an instant.

## [1.13.2] - 2026-12-28

### Fixed

- The development server works again, with a single version of Vite.

## [1.13.1] - 2026-12-28

### Changed

- Large files are split by subject, and what was written twice is written once.

### Fixed

- File sizes follow the language, the settings and the series organizer show their errors, and the folder menu is no longer cut in a narrow window.

## [1.13.0] - 2026-12-28

### Added

- **Windows**: folders are really watched, Verso stays near the clock and can open with the session, and HEIC and RAW photos open with the formats installed in Windows.
- Each version has its installers again: DMG, ZIP, Windows setup and MSI, with their checksums.

### Fixed

- **Windows**: photos that are only in OneDrive are not downloaded by surprise. Restored and split photos keep the direction, the date and the place of the original.

## [1.12.0] - 2026-12-28

### Added

- **macOS**: native toolbar, sidebar, complete menus and settings window. Verso follows the accent color, the theme, the contrast and the transparency of the system.

## [1.11.8] - 2026-12-28

### Changed

- **macOS**: dialogs and file choosers are real sheets. A click beside a dialog no longer closes it, so typed text is not lost.

## [1.11.7] - 2026-12-28

### Changed

- **macOS**: naming, sorting, undo and settings use the same Rust rules as Windows. An older version cannot read the settings saved by this one; it sets them aside without deleting them.

## [1.11.6] - 2026-12-28

### Fixed

- **Windows**: numbering continues with the separator and the zeros of the folder, a file that is still being copied is not renamed, and the inside of photo libraries is left alone.

## [1.11.5] - 2026-12-28

### Changed

- What photos contain is remembered in the shared index, without a limit on their number.

## [1.11.4] - 2026-12-28

### Fixed

- One photo analysis for both systems. Dismissed suggestions no longer come back, and renaming a photo no longer starts its analysis again.

## [1.11.3] - 2026-12-28

### Fixed

- Faces beyond 1,200 and duplicates beyond 2,500 photos are no longer ignored, and folders without changes are not read again.

## [1.11.2] - 2026-12-28

### Fixed

- One engine writes metadata, on a copy that is checked before it replaces the photo. The undo history survives a restart, and an export never replaces a file.

## [1.11.1] - 2026-12-28

### Changed

- The Rust core is shared in `crates/verso-core`.

## [1.11.0] - 2026-12-19

### Added

- **Visual Duplicate Grouping & File Context in People Cluster Drawers (`PeopleClusterBanner`, `FaceClusterer`, Rust `index_db`)**: Tags visually duplicate scans and copied files (`dHash` Hamming distance <= 5, with exact crop/embedding fallback) with a shared `visualDuplicateGroupID` across macOS Swift and Windows Rust while promoting the shallowest non-copy original as primary lead. Face cluster review tiles now display Finder-style middle-truncated filenames (preserving trailing frame numbers and `copy` suffixes) plus the leaf subfolder name, stack visual duplicate copies behind an interactive `xN` badge with an inline bar to expand or regroup all copies, and reflect unique photo counts on cluster pills.

## [1.10.0] - 2026-12-19

### Added

- **Direct Apple Contacts Creation (`createContact` & `CreateContactModal`)**: When tagging a face (`FaceTagModal`), naming an unknown face cluster (`PeopleClusterBanner`), or typing a person in the side inspector (`VersoStudio`), if no matching Apple Contact exists, Verso offers a 1-click **Create in Apple Contacts** option. The modal pre-splits first and last name, accepts optional nickname, email, and phone fields, checks for existing contacts to avoid duplicates, and optionally crops the tagged face into a 400x400 circular portrait saved directly to the user's macOS Contacts container via `Contacts.framework`.

## [1.9.0] - 2026-12-19

### Added

- **Global On-Device AI Triage Hub in `FolderOverview` (`AIReviewQueue.tsx`)**: Unifies all local AI predictions into a single 1-click verifiable review hub with a master **Approve all high-confidence (>= 88%)** action (covering known biometric faces, folder/roll/OCR dates, roll-shared locations, and paired `_verso` notes) alongside dedicated batch cards for offline bilingual captions, lossless orientation fixes (`rotateMediaLossless`), and non-destructive vintage color restorations (`_restored.jpg` copies leaving masters untouched).
- **Laplacian Sharpness Badges in Duplicate Comparison Cards**: Displays each duplicate scan's optical sharpness score (`0..100`) alongside dimensions and file size so users can verify why Verso recommends the sharpest master.

## [1.8.0] - 2026-12-19

### Added

- **Smart Event, Holiday, Season & Film-Roll Date/Place Predictions (`aiPredictions.ts`)**: Automatically infers verifiable historical dates from filenames, subfolders, holidays (`Noël 1997`, `Halloween`, `Saint-Jean`), seasons (`1995 - Été`), and sibling photos sharing the same analog scanner roll ID (`596295`, `675757`, `ZDIRECTFILM`) with explicit confidence scores and persistent dismissals.
- **100% Offline Bilingual FR/EN Caption Composer**: Generates verifiable natural-language souvenir captions combining local Vision scene tags, identified people, clean event titles, places, and dates whenever a photo's story field is empty.
- **1-Click Visual Same-Scene Propagation Banner in `VersoStudio`**: Immediately after stamping a date or location on a photo, queries cached local scene embeddings (`findVisuallySimilarPhotos`) and offers 1-click undoable propagation to visually similar undated/unlocated photos from the same scene.

## [1.7.0] - 2026-12-19

### Added

- **Local Visual Scene Embeddings (`findVisuallySimilarPhotos`)**: Extracts and caches L2-normalized scene feature prints directly into SQLite WAL during the low-priority startup indexing pass (Apple Vision `VNGenerateImageFeaturePrintRequest` on macOS, 96-D spatial color and gradient scene prints in Rust on Windows), enabling instant offline same-scene similarity queries across a folder without re-decoding photos during navigation.
- **Automatic Local AI Hygiene (Sharpness, Orientation & Vintage Cast)**: Computes a deterministic 0 to 100 2D Laplacian optical sharpness score (used to pick the sharpest master in duplicate groups when resolutions match), classifies yellowed/magenta/faded vintage prints (`warm_yellow`, `magenta`, `faded`, `neutral`), and probes sideways/upside-down scanned portraits to surface verifiable lossless rotation suggestions that clear immediately upon rotation.

## [1.6.0] - 2026-12-19

### Added

- **Live Side-Panel Editing inside Overview Drilldowns & Photo Loupe**: Clicking any person, place, year, decade, or map cluster in `Aperçu` now opens an embedded split-view `VersoStudio` workspace with all 4 Finder views, missing-metadata filter pills, multi-select batch editing, and a clickable preview hero in the side inspector. Opening a photo in the full-resolution Loupe lightbox (`PhotoLoupeModal`) now also includes a live toggleable Apple-style side editor (`Modifier` / `I`) with `Apply & Next (⌘↵)` so users can inspect zoomed details and annotate simultaneously.
- **Apple-Editorial PDF Souvenir Album Redesign (`SouvenirBookExporter` & `souvenir_pdf.rs`)**: Upgraded local PDF photobook output to print-editorial quality on macOS and Windows with 3 curated themes (**Apple Gallery**, **Warm Linen**, **Museum Dark**), 3 layouts (**Monograph 1/page**, **Diptych 2/page**, **Editorial Collage 3-4/page** with face-aware framing), hero triptych cover pages, archival passe-partout mats with soft ambient drop shadows, serif/sans editorial typography, localized human-readable French/English dates, chronological sorting, running headers, and alternating folio numbers.

## [1.5.0] - 2026-12-19

### Added

- **Master Files Read-Only Lock (`getMasterFilesLocked` / `setMasterFilesLocked`)**: Added a persistent Read-Only Master Protection toggle in `Settings (⌘,)` that blocks all metadata writes, rotations, background watcher renames, and folder reorganization commands on original master files while keeping non-destructive exports, restored copies, flatbed split copies, PDF books, and archival backups enabled on both macOS and Windows.
- **Complete Archival Inventory Export (`exportArchivalInventory`)**: Exports every archived photo's dates, locations, GPS coordinates, people, face regions, and verso stories into an Excel-compatible UTF-8 BOM CSV (`Verso-Inventory.csv`) and a lossless JSON backup (`Verso-Inventory.json`) locally on macOS (`ArchivalInventoryExporter.swift`) and Windows (`inventory_export.rs`).
- **Turnkey Distribution Packaging (`scripts/package-dmg.sh` & SHA-256 Checksums)**: Added `make dmg` producing a drag-and-drop `Verso-macOS-arm64.dmg` with `/Applications` symlink alongside `SHA256SUMS-macos.txt` and `SHA256SUMS-windows.txt` in `.github/workflows/release.yml`.

## [1.4.0] - 2026-12-19

### Added

- **Windows/Rust Local AI Engine Parity (`ai_engine.rs`)**: Implemented 100% offline cross-platform local AI indexing in the Tauri/Rust desktop backend matching the macOS startup indexing architecture:
  - **Low-Priority Startup Indexer**: Runs once in a single background thread at launch (and on folder add or resume), pushing live pausable progress to `window.__VERSO_AI_PROGRESS__` while keeping subfolder navigation read-only against SQLite WAL.
  - **Local Face Detection & 128-D Descriptor Extraction**: Detects face candidate regions and extracts 128-D L2-normalized descriptors persisted in `VersoIndexDB`, powering `detectFaces`, `suggestFaces`, and `analyzeFolderPeople` with parent-gallery exemplar matching.
  - **Quartz Film Date Stamp Parser, `_verso`/`_back`/`_dos` Pairing & Windows Runtime OCR**: Parses analog 35mm/APS film date stamps, pairs back-of-photo OCR notes (invoking native offline `Windows.Media.Ocr` on Windows), classifies offline bilingual-compatible scene tags (`sky`, `beach`, `snow`, `forest`, `indoor`, `people`), and persists all insights into SQLite WAL.

## [1.3.0] - 2026-12-19

### Added

- **Offline Memory Map & Interactive Decade Timeline**: Added a 100% offline SVG geographic map (`OfflineGeoMap`) plotting clustered GPS photo pins (with world/focus viewport toggle and click-to-drilldown) alongside a clickable decade timeline bar chart (`1900s` to `2020s`) in `Overview`.
- **Print-Ready Family Souvenir PDF Album Export (`exportSouvenirBookPdf`)**: Added native zero-dependency PDF book generation (`SouvenirBookExporter` on macOS via CoreGraphics + CoreText, `souvenir_pdf.rs` on Windows/Rust) with a Warm Matte Paper cover page, `1 photo / page` or `2 photos / page` spreads, dates, places, identified people, and verso stories.

## [1.2.0] - 2026-12-19

### Added

- **Multi-Photo Flatbed Scan Splitter & Auto-Deskew (`splitFlatbedScan`)**: Detects 1 to 8 paper prints scanned together on a flatbed scanner (Apple Vision quadrilateral detection + `CIPerspectiveCorrection` on macOS, bright-bed connected-component segmentation on Windows/Rust) and saves straightened individual copies while keeping master scans untouched byte-for-byte.
- **Non-Destructive Vintage Color Restoration (`previewPhotoRestoration` / `saveRestoredPhotoCopy`)**: Neutralizes faded yellow/magenta color casts from 1970s/1980s paper prints via an interactive Before/After split-curtain modal (`PhotoRestorationModal`) and saves metadata-preserving `_restored.jpg` copies without modifying originals.

## [1.1.0] - 2026-12-19

### Added

- **Rapid Archival Triage Flow**: Added **Apply & Next (`⌘↵`)** to stamp metadata and advance automatically to the next undated/incomplete photo, plus a one-click **Reuse previous date & place** preset in `Photos (Verso)`.
- **Large Text & High Contrast Accessibility Modes**: Added user-selectable **Text size (Standard / Large)** and **High contrast** toggles in `Settings (⌘,)` without altering face-tagging coordinates.
- **Live Startup AI Indexing Progress**: Added `getAIIndexProgress`, `setAIIndexPaused`, and `__VERSO_AI_PROGRESS__` push updates displaying a compact pausable progress indicator in the sidebar footer while startup face/OCR indexing runs.

## [1.0.1] - 2026-12-18

### Fixed

- Restricted heavy Vision/CoreML biometric face detection and scan OCR indexing to a single low-priority background pass at application startup (`scheduleStartupAIIndexingPass`), making `analyzeFolderPeople` and `analyzeFolderScans` 100% read-only against local SQLite (`forceIndex: false`) during subfolder navigation.
- Fixed UI subfolder navigation responsiveness: eliminated stale previous-subfolder items on scope transitions in `useFolderMediaStore`, removed vertical layout shifts from `PeopleClusterBanner` in compact Studio mode, reset virtualized scroll offsets on subfolder switch, rolled up recursive media counts with automatic tree expansion in `Sidebar`, and synchronized `RuleWorkbench` header paths and `SubfolderTable` prefix filtering.

## [1.0.0] - 2026-12-18

### Added

- **100% On-Device Biometric Face Clustering (`ArcFace-R100` ANE + SQLite3 WAL Index)**:
  - Bundled SHA-256-verified Apple Neural Engine `FaceEmbedding.mlmodelc` inside `Verso.app` (`scripts/fetch-models.sh` + `scripts/bundle-app.sh`) for 100% air-gapped 512-D face embeddings (`~18 ms/face`), paired with persistent local SQLite3 WAL storage (`VersoIndexDB` on macOS, `rusqlite` on Windows).
  - Unsupervised cold-start face clustering (`Who is this?`) with same-photo cannot-link constraints, active known-person matching, persistent negative dismissal learning, and `PeopleClusterBanner` in both `Photos (Verso)` and `Overview`.
- **Verifiable Film Date & Verso OCR, Roll Neighbor Inference & Visual Scene Search**:
  - Local `ScanIntelligenceEngine` detecting printed 35mm/APS quartz date stamps (including 90°/270° portrait edges) and `_verso` / `_back` / `_dos` back-of-photo notes, surfaced strictly as human-verified side-panel suggestions when metadata is missing (never written automatically).
  - Roll-series neighbor date/place inference (`+/- 4` frames), bilingual FR/EN visual concept search across 1,300+ `VNClassifyImageRequest` scene tags, lossless EXIF orientation rotation (`rotateMediaLossless`), and 64-bit `dHash` visual duplicate detection in `Overview`.
- **On-Device Voice Storyteller, Full-Res Loupe Lightbox & Share-Ready Export**:
  - Strict offline voice dictation (`SFSpeechRecognizer` with `requiresOnDeviceRecognition = true`) and bilingual `storyVoiceParser` pre-filling verifiable Date, Place (with offline GPS), People, and Story in the side panel.
  - Full-resolution `PhotoLoupeModal` (`Space` or double-click) with 2048px Retina previews, `1x / 1.75x / 2.5x` zoom + drag pan, keyboard navigation, face-box toggle, and lossless rotation.
  - Non-destructive `PhotoExportEngine` (`exportPhotosNormalized`) exporting JPEG, HEIC, or Original copies (`Full`, `4K`, `2048px`) with 100% EXIF/IPTC/XMP/GPS/People/FaceRegions preserved and optional filesystem creation/modification date alignment to historical capture dates (including pre-1970 scans).
- **Local AI Settings Panel**:
  - Added an **On-Device AI Engine (100% Offline)** section in `Settings (⌘,)` displaying active biometric model status, indexed photo/face counts, dismissed suggestion count, SQLite index size, and one-click local index reset.

### Fixed

- Fixed broken `[?]` thumbnails on folder/file paths containing spaces via strict RFC 3986 percent-encoding and direct in-process `ImageIO` decoding for large 70+ MB `.tif` archival scans.
- Restored native macOS WindowServer titlebar dragging across the top `36pt` window chrome strip in non-fullscreen mode while preserving traffic-light buttons, resize borders, and double-click zoom.

## [0.6.0] - 2026-12-18

### Added

- Non-blocking two-phase folder loading (`fastOnly` directory listing + progressive native metadata streaming), `VirtualizedPhotoGrid`, memory+disk `verso://thumb` caching, and strict zero-mock verification (`scripts/verify-hygiene.mjs`).
- Finder-style 4-view switcher (`Icons`, `List`, `Columns`, `Gallery`), smart `⌘F` search bar with scope bar, `Overview` analytics tab, and `Settings (⌘,)` with GitHub Releases update checker.
- Cross-platform Rust + Tauri 2 backend (`apps/desktop-tauri/`) for Windows 11 and macOS parity, adaptive macOS 27 Liquid Glass + Windows 11 Fluent design tokens, and multi-OS CI/Release pipelines.

## [0.1.0] - 2026-12-16

### Added

- Native Swift 6 macOS daemon (`VersoCore`, `VersoSystem`, `VersoMetadata`, `VersoApp`) paired with a React 19 + TypeScript UI.
- Real-time FSEvents folder watching with sequential renaming (`perPrefix` and `perFolder` counters), atomic Undo batches, stray-space cleanup, folder capitalization, multi-series organizer, and smart root inbox routing.
