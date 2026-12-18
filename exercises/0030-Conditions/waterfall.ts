let started: boolean = false;
let topWater: number = 100;
let middleWater: number = 0;
let bottomWater: number = 0;

function setup() {
    createCanvas(400, 430);
    background("white");
    textAlign(CENTER, CENTER);

    fill("midnightblue");
    textSize(32);
    text("Click to start", width / 2, height / 2);
}

function mouseClicked() {
    if (!started) {
        // The first click only starts the game.
        started = true;
    } else {
        // Upper button: top to middle
        if (mouseX >= 140 && mouseX < 190 && mouseY >= 80 && mouseY < 130) {
            if (topWater > 0) {
                topWater -= 10;
                middleWater += 10;
            }
        }

        // Lower button: middle to bottom
        if (mouseX >= 270 && mouseX < 320 && mouseY >= 210 && mouseY < 260) {
            if (middleWater > 0) {
                middleWater -= 10;
                bottomWater += 10;
            }
        }
    }

    background("white");

    // Each unit is one pixel high. Subtract the height from the tank's bottom.
    noStroke();
    fill("deepskyblue");
    rect(20, 120 - topWater, 100, topWater);
    rect(150, 250 - middleWater, 100, middleWater);
    rect(280, 380 - bottomWater, 100, bottomWater);

    // Draw the outlines over the water.
    noFill();
    stroke("midnightblue");
    strokeWeight(4);
    rect(20, 20, 100, 100);
    rect(150, 150, 100, 100);
    rect(280, 280, 100, 100);

    noStroke();
    fill("midnightblue");
    textSize(26);
    text(topWater, 70, 145);
    text(middleWater, 200, 275);
    text(bottomWater, 330, 405);

    fill("lightgray");
    rect(140, 80, 50, 50);
    rect(270, 210, 50, 50);

    fill("midnightblue");
    textSize(32);
    text("V", 165, 105);
    text("V", 295, 235);
}
