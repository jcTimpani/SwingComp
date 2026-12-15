window.onload = function () {
  const VF = Vex.Flow;

  const workspace = document.getElementById("workspace");
  const toggleControlsBtn = document.getElementById("toggle-controls-btn");

  toggleControlsBtn.addEventListener("click", function () {
    const isCollapsed = workspace.classList.toggle("sidebar-collapsed");

    toggleControlsBtn.textContent = isCollapsed ? "›" : "‹";

    toggleControlsBtn.setAttribute("aria-expanded", String(!isCollapsed));

    toggleControlsBtn.setAttribute(
      "aria-label",
      isCollapsed ? "Expand settings" : "Collapse settings",
    );
  });

  const densitySlider = document.getElementById("density-slider");

  const byId = (id) => document.getElementById(id);
  const panel = document.querySelector(".music-panel");
  const ranges = ["", "25–45%", "45–70%", "70–100%"];
  let current, previous;

  function render(score) {
    const { numMeasures, patterns, includeRide } = score;
    const div = byId("output");
    div.replaceChildren();
    byId("summary").textContent = score.summary;

    // Determine the stave width and layout based on the number of measures.

    const availableWidth = Math.max(320, div.clientWidth);

    const measuresPerLine = Math.min(
      numMeasures,
      availableWidth >= 1240 ? 4 : availableWidth >= 680 ? 2 : 1,
    );

    const staveWidth = Math.max(
      300,
      Math.floor((availableWidth - 20) / measuresPerLine),
    );

    const heightPerLine = 150;
    const rendererWidth = staveWidth * measuresPerLine + 20;
    let context;
    // Each system can move intact onto the next printed page.
    for (let measure = 0; measure < numMeasures; measure++) {
      if (measure % measuresPerLine === 0) {
        const system = document.createElement("div");
        div.append(system);
        const renderer = new VF.Renderer(system, VF.Renderer.Backends.SVG);
        renderer.resize(rendererWidth, heightPerLine);
        context = renderer.getContext();
      }
      const xOffset = (measure % measuresPerLine) * staveWidth;

      // Create a stave for each measure
      const stave = new VF.Stave(10 + xOffset, 40, staveWidth);
      if (measure === 0) {
        stave.addClef("percussion");
      }

      stave.setContext(context).draw();

      // Show measure numbers at the start of each system.
      if (measure % measuresPerLine === 0) {
        context.setFont("Space Grotesk", 12, "600");
        context.fillText(
          String(measure + 1),
          stave.getX() + 4,
          stave.getY() - 8,
        );
      }

      const combinedArray = patterns[measure];

      // Helper function to map elements of the array to musical note keys
      function getNoteFromChar(char) {
        switch (char) {
          case "r": // Ride cymbal
            return { key: "f/5/x2" };
          case "h": // Hi-hat
            return { key: "d/4/x2" };
          case "s": // Snare
            return { key: "c/5" };
          case "b": // Bass drum
            return { key: "f/4" };
          case "x": // Rest
            return { key: "c/5" };
          default:
            console.error("Invalid character encountered: " + char);
            return null;
        }
      }

      function getPlayableChars(combo) {
        return combo.split("").filter((c) => c !== "x");
      }

      function createNoteFromCombo(combo, noteDuration, restDuration) {
        const playableChars = getPlayableChars(combo);
        if (playableChars.length === 0) {
          return new VF.StaveNote({
            keys: ["c/5"],
            duration: restDuration,
            clef: "percussion",
          });
        }

        const keys = playableChars.map((c) => getNoteFromChar(c).key);
        return new VF.StaveNote({
          keys: keys,
          duration: noteDuration,
          clef: "percussion",
        });
      }

      // Create notes beat-by-beat so first-partial-only triplets become quarter notes.
      const notes = [];
      const triplets = [];
      const beams = [];
      for (let i = 0; i < combinedArray.length; i += 3) {
        const beatCombos = combinedArray.slice(i, i + 3);
        const firstHasNote = getPlayableChars(beatCombos[0]).length > 0;
        const secondHasNote = getPlayableChars(beatCombos[1]).length > 0;
        const thirdHasNote = getPlayableChars(beatCombos[2]).length > 0;
        const pattern =
          (firstHasNote ? 4 : 0) +
          (secondHasNote ? 2 : 0) +
          (thirdHasNote ? 1 : 0);

        switch (pattern) {
          // 100 = Quarter note
          case 4:
            notes.push(createNoteFromCombo(beatCombos[0], "q", "qr"));
            continue;

          // 101 = Two beamed eighth notes
          case 5: {
            const eighthNotes = [
              createNoteFromCombo(beatCombos[0], "8", "8r"),
              createNoteFromCombo(beatCombos[2], "8", "8r"),
            ];

            notes.push(...eighthNotes);
            beams.push(new VF.Beam(eighthNotes));
            continue;
          }

          // 000 = Quarter rest (only when ride is disabled)
          case 0:
            if (!includeRide) {
              notes.push(
                new VF.StaveNote({
                  keys: ["c/5"],
                  duration: "qr",
                  clef: "percussion",
                }),
              );
              continue;
            }
            break;

          // 001 = Eighth rest + eighth note
          case 1:
            notes.push(
              new VF.StaveNote({
                keys: ["c/5"],
                duration: "8r",
                clef: "percussion",
              }),
              createNoteFromCombo(beatCombos[2], "8", "8r"),
            );
            continue;
        }

        const tripletNotes = [
          createNoteFromCombo(beatCombos[0], "8", "8r"),
          createNoteFromCombo(beatCombos[1], "8", "8r"),
          createNoteFromCombo(beatCombos[2], "8", "8r"),
        ];

        notes.push(...tripletNotes);
        triplets.push(new VF.Tuplet(tripletNotes));

        // Only beam the first two notes if the last one is a rest
        const noRestInLast = !tripletNotes[2].isRest();
        const noRestInFirstTwo =
          !tripletNotes[0].isRest() && !tripletNotes[1].isRest();

        if (noRestInLast) {
          beams.push(new VF.Beam(tripletNotes)); // Beam all three
        } else if (noRestInFirstTwo) {
          beams.push(new VF.Beam(tripletNotes.slice(0, 2))); // Only beam first two
        }
      }

      // Create a voice in 4/4 time and add the notes
      const voice = new VF.Voice({ num_beats: 4, beat_value: 4 });
      voice.addTickables(notes);

      // Format notes to the true drawable width between the stave's start/end note bounds.
      const noteAreaWidth = stave.getNoteEndX() - stave.getNoteStartX() - 8;
      new VF.Formatter().joinVoices([voice]).format([voice], noteAreaWidth);

      // Render the voice and notes
      voice.draw(context, stave);

      // Render the triplets (grouping)
      triplets.forEach(function (tuplet) {
        tuplet.setContext(context).draw();
      });

      // Render the beams
      beams.forEach(function (beam) {
        beam.setContext(context).draw();
      });
    }
  }

  function generate() {
    const numMeasures = Number(byId("num-measures").value);
    const useSnare = document.getElementById("snare-checkbox").checked;
    const useBass = document.getElementById("bass-checkbox").checked;
    const useHiHat = document.getElementById("hihat-checkbox").checked;
    const includeRide = document.getElementById("ride-ostinato").checked;
    const selectedDensity = parseInt(densitySlider.value, 10);
    let snareRepetitionCount = 0;
    let bassRepetitionCount = 0;
    let hiHatRepetitionCount = 0;

    function shuffleArray(values) {
      const shuffledValues = [...values];

      for (let i = shuffledValues.length - 1; i > 0; i--) {
        const swapIndex = Math.floor(Math.random() * (i + 1));
        [shuffledValues[i], shuffledValues[swapIndex]] = [
          shuffledValues[swapIndex],
          shuffledValues[i],
        ];
      }

      return shuffledValues;
    }

    function getDensityRange(densityLevel, maxNotes) {
      const densityRanges = {
        1: [0.25, 0.45],
        2: [0.45, 0.7],
        3: [0.7, 1.0],
      };

      const [minRatio, maxRatio] =
        densityRanges[densityLevel] || densityRanges[2];
      const minNotes = Math.max(1, Math.round(maxNotes * minRatio));
      const maxNotesInRange = Math.max(
        minNotes,
        Math.round(maxNotes * maxRatio),
      );

      return {
        minNotes,
        maxNotes: Math.min(maxNotes, maxNotesInRange),
      };
    }

    function getRandomInteger(minValue, maxValue) {
      if (maxValue <= minValue) {
        return minValue;
      }

      return Math.floor(Math.random() * (maxValue - minValue + 1)) + minValue;
    }

    function getSelectedNotePositions(allowedPositions, densityLevel) {
      const shuffledPositions = shuffleArray(allowedPositions);
      const { minNotes, maxNotes } = getDensityRange(
        densityLevel,
        allowedPositions.length,
      );
      const noteCount = getRandomInteger(minNotes, maxNotes);

      return new Set(shuffledPositions.slice(0, noteCount));
    }

    function generateOstinato() {
      const ostinatoArray = includeRide
        ? useHiHat
          ? ["r", "x", "x", "r", "x", "r", "r", "x", "x", "r", "x", "r"]
          : ["r", "x", "x", "rh", "x", "r", "r", "x", "x", "rh", "x", "r"]
        : Array(12).fill("x");
      const randomArray = Array(12).fill("x");
      const selectedDifficulty = document.getElementById("difficulty").value;

      // Adjust the valid positions for notes based on difficulty level
      let allowedPositions = [];

      if (selectedDifficulty === "1") {
        // Level 1: Only downbeats (1, 2, 3, 4)
        allowedPositions = [0, 3, 6, 9]; // First note of each beat
      } else if (selectedDifficulty === "2") {
        // Level 2: Downbeats and the third partial of triplets
        allowedPositions = [0, 2, 3, 5, 6, 8, 9, 11]; // First and third note of each beat
      } else if (selectedDifficulty === "3") {
        // Level 3: All positions (what we currently have)
        allowedPositions = Array.from({ length: 12 }, (_, i) => i); // All positions (0-11)
      }

      const selectedNotePositions = getSelectedNotePositions(
        allowedPositions,
        selectedDensity,
      );

      for (let i = 0; i < randomArray.length; i++) {
        if (selectedNotePositions.has(i)) {
          let newNote;
          let availableVoices = [];

          if (useSnare) availableVoices.push("s");
          if (useBass) availableVoices.push("b");
          if (useHiHat) availableVoices.push("h");

          // If neither checkbox is checked, don't generate a note.
          if (availableVoices.length === 0) {
            newNote = "x";
          } else {
            let choices = [...availableVoices];

            if (snareRepetitionCount >= 3) {
              choices = choices.filter((v) => v !== "s");
            }

            if (bassRepetitionCount >= 2) {
              choices = choices.filter((v) => v !== "b");
            }

            // Never allow two hi-hats in a row
            if (hiHatRepetitionCount >= 2) {
              choices = choices.filter((v) => v !== "h");
            }

            newNote =
              choices.length > 0
                ? choices[Math.floor(Math.random() * choices.length)]
                : "x";
          }

          // Update repetition counts and set the note
          if (newNote === "s") {
            snareRepetitionCount++;
            bassRepetitionCount = 0;
            hiHatRepetitionCount = 0;
          } else if (newNote === "b") {
            bassRepetitionCount++;
            snareRepetitionCount = 0;
            hiHatRepetitionCount = 0;
          } else if (newNote === "h") {
            hiHatRepetitionCount++;
            snareRepetitionCount = 0;
            bassRepetitionCount = 0;
          } else {
            snareRepetitionCount = 0;
            bassRepetitionCount = 0;
            hiHatRepetitionCount = 0;
          }

          randomArray[i] = newNote;
          lastNote = newNote;
        } else {
          randomArray[i] = "x"; // Rest for all non-allowed positions
          snareRepetitionCount = 0;
          bassRepetitionCount = 0;
          hiHatRepetitionCount = 0;
        }
      }

      // Combine the ostinato with the random snare/bass notes
      const combinedArray = [];
      for (let i = 0; i < ostinatoArray.length; i++) {
        const cymbal = ostinatoArray[i];
        const drum = randomArray[i];

        combinedArray[i] = Array.from(
          new Set((cymbal + drum).split("").filter((c) => c !== "x")),
        ).join("");
      }

      return combinedArray;
    }

    previous = current;
    current = {
      numMeasures,
      includeRide,
      patterns: Array.from({ length: numMeasures }, generateOstinato),
      summary: [
        numMeasures + (numMeasures === 1 ? " measure" : " measures"),
        "Level " + byId("difficulty").value,
        ranges[selectedDensity] + " density",
      ].join(" · "),
    };
    byId("previous").disabled = !previous;
    render(current);
    byId("generate-btn").textContent = "Regenerate";
  }

  const controls = [...document.querySelectorAll("form input, form select")];
  const valueOf = (el) => (el.type === "checkbox" ? el.checked : el.value);
  try {
    const saved = JSON.parse(
      localStorage.getItem("swingcomp.settings.v1") || "{}",
    );
    for (const el of controls) {
      if (typeof saved[el.id] === "boolean" && el.type === "checkbox")
        el.checked = saved[el.id];
      else if (
        el.matches("select") &&
        [...el.options].some((o) => o.value === saved[el.id])
      )
        el.value = saved[el.id];
      else if (el === densitySlider && ["1", "2", "3"].includes(saved[el.id]))
        el.value = saved[el.id];
    }
  } catch {
    /* Storage may be disabled. */
  }
  function updateDensity() {
    byId("range").value = ranges[densitySlider.value];
    densitySlider.setAttribute("aria-valuetext", byId("range").value);
  }
  updateDensity();
  byId("ostinato-form").oninput = () => {
    updateDensity();
    try {
      localStorage.setItem(
        "swingcomp.settings.v1",
        JSON.stringify(
          Object.fromEntries(controls.map((el) => [el.id, valueOf(el)])),
        ),
      );
    } catch {
      /* Keep practice available without storage. */
    }
  };
  byId("generate-btn").onclick = byId("again").onclick = generate;
  byId("previous").onclick = () => {
    [current, previous] = [previous, current];
    render(current);
    byId("generate-btn").textContent = "Regenerate";
  };
  byId("full").hidden = !document.fullscreenEnabled;
  byId("full").onclick = async () => {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await panel.requestFullscreen();
  };
  document.onfullscreenchange = () => {
    byId("full").textContent = document.fullscreenElement
      ? "Exit fullscreen"
      : "Fullscreen";
  };
  document.addEventListener("keydown", (event) => {
    if (
      event.code !== "Space" ||
      event.target.closest("input,select,button") ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey
    )
      return;
    event.preventDefault();
    if (!event.repeat) generate();
  });
  let timer, width;
  new ResizeObserver(([entry]) => {
    if (width === entry.contentRect.width) return;
    width = entry.contentRect.width;
    clearTimeout(timer);
    timer = setTimeout(() => render(current), 100);
  }).observe(byId("output"));
  byId("print").onclick = () => window.print();
  generate();
};
