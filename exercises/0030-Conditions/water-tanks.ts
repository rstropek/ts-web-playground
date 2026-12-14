// Remember the amount between clicks. The other tank holds the rest.
let leftWater: number = 50;

function setup() {
    createCanvas(400, 280);
    background("white");
    textAlign(CENTER, CENTER);

    // The buttons stay the same throughout the exercise.
    noStroke();
    fill("lightgray");
    rect(170, 50, 60, 60);
    rect(170, 130, 60, 60);

    fill("midnightblue");
    textSize(40);
    text(">", 200, 80);
    text("<", 200, 160);

    // Both tanks start half full.
    fill("deepskyblue");
    rect(20, 120, 120, 100);
    rect(260, 120, 120, 100);

    noFill();
    stroke("midnightblue");
    strokeWeight(4);
    rect(20, 20, 120, 200);
    rect(260, 20, 120, 200);

    noStroke();
    fill("midnightblue");
    textSize(30);
    text(leftWater, 80, 250);
    text(100 - leftWater, 320, 250);
}

function mouseClicked() {
    // Both buttons have the same left and right edges.
    if (mouseX >= 170 && mouseX < 230) {
        if (mouseY >= 50 && mouseY < 110 && leftWater > 0) {
            leftWater -= 10;
        } else if (mouseY >= 130 && mouseY < 190 && leftWater < 100) {
            leftWater += 10;
        }
    }

    let rightWater: number = 100 - leftWater;

    // Clear the tanks and numbers, leaving the buttons in place.
    noStroke();
    fill("white");
    rect(0, 0, 160, 280);
    rect(240, 0, 160, 280);

    // Subtract the height of the water from the bottom of each tank.
    let leftHeight: number = leftWater * 2;
    let rightHeight: number = rightWater * 2;
    fill("deepskyblue");
    rect(20, 220 - leftHeight, 120, leftHeight);
    rect(260, 220 - rightHeight, 120, rightHeight);

    noFill();
    stroke("midnightblue");
    strokeWeight(4);
    rect(20, 20, 120, 200);
    rect(260, 20, 120, 200);

    noStroke();
    fill("midnightblue");
    textSize(30);
    text(leftWater, 80, 250);
    text(rightWater, 320, 250);
}
