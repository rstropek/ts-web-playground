// Symbol chosen by child 1. An empty string means that
// child 1 has not chosen yet.
let firstChoice: string = "";

// Becomes true once both children have chosen. After that,
// further clicks are ignored.
let finished: boolean = false;

function setup() {
    createCanvas(360, 120);
    background("white");
    noStroke();
    textAlign(CENTER, CENTER);

    // Colored backgrounds for the three symbols
    fill("gold");
    rect(0, 0, 120, 80);
    fill("blue");
    rect(120, 0, 120, 80);
    fill("darkred");
    rect(240, 0, 120, 80);

    textSize(40);
    text("🪨", 60, 40);
    text("✂️", 180, 40);
    text("📄", 300, 40);

    fill("black");
    textSize(18);
    text("Kind 1 ist dran.", 180, 100);
}

function mouseClicked() {
    // Find out which symbol has been clicked. An empty string means that
    // the click was not on a symbol (i.e. in the text area).
    let choice: string = "";
    if (mouseY < 80) {
        if (mouseX < 120) {
            choice = "🪨";
        } else if (mouseX < 240) {
            choice = "✂️";
        } else {
            choice = "📄";
        }
    }

    // Ignore clicks that are not on a symbol and
    // clicks after the game has finished.
    if (choice !== "") {
        if (finished === false) {
            // Clear the text area at the bottom
            fill("white");
            rect(0, 80, width, 40);
            fill("black");

            if (firstChoice === "") {
                // First click -> remember choice of child 1
                firstChoice = choice;
                text("Kind 2 ist dran.", 180, 100);
            } else {
                // Second click -> determine the winner. We assume that child 2
                // wins and only check for a draw and the cases in which child 1 wins.
                let result: string = "Kind 2 gewinnt!";

                if (firstChoice === choice) {
                    result = "Unentschieden!";
                } else if (firstChoice === "🪨") {
                    if (choice === "✂️") {
                        result = "Kind 1 gewinnt!";
                    }
                } else if (firstChoice === "✂️") {
                    if (choice === "📄") {
                        result = "Kind 1 gewinnt!";
                    }
                } else if (firstChoice === "📄") {
                    if (choice === "🪨") {
                        result = "Kind 1 gewinnt!";
                    }
                }

                text(firstChoice + " – " + choice + "   " + result, 180, 100);
                finished = true;
            }
        }
    }
}
