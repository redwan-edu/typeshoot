const words = (list: string): readonly string[] => list.trim().split(/\s+/);

/**
 * All words, sorted by their length. How hard they are to type decides when they come: see grades.ts. Written by hand: common enough to recognise, spelled the same
 * in British and American English, and with plenty of choice for every first letter.
 */
export const WORDS_BY_TIER: readonly (readonly string[])[] = [
  // Tier 1: 3 to 5 letters.
  words(`
    acid agony ahead alarm alert alive alley angry ankle arm arrow ash aside attic axe
    bat beast bite black blade blood blunt board body bolt bone brain break brick burn bury
    cage cave chase chill choke claw clock cloud cold crack crawl creak creep crow crowd cry crypt cut
    damp dark dead decay deep demon dim dirt ditch door doubt drain dread drip drown dusk dust
    early earth east echo edge eerie eight elbow ember empty enemy enter evil exit eye
    face fade fall fang fear fence fight fire flame flash flesh flood floor fog foul fuse
    gasp gate ghost ghoul giant glass gloom glow grab grave grim grip groan growl guard gust gut
    hack hand harm haunt heart heavy hide hiss hole hook horn hour howl hunt hurt
    ice icy idle ill inch index ink inner input iron itch ivory
    jab jail jam jar jaw jeans jet jolt judge jump junk jury
    keep key kick kill king kit knee knife knock knot known
    lair lamp laser last late layer leak leap leg light limb limp lock lost loud lunge
    mad mask maze meat metal midst mist moan moon moss mouth mud murky
    nail name nasty near neck nerve never next night noise north numb nurse
    oak oath ocean odd oil old ooze open orbit order outer oven owl own
    pain pale panic pipe pit plank power prey probe pulse punch pure push
    quack quake queen queue quick quiet quilt quit quite quote
    rage rail rain rat raven razor red rip risk roar robe rope rot rough round run rust
    scar scary scent shade shake sharp shock shoot sick skin skull slime smell smoke snap spine stain steam storm
    talon teeth tense thick thin thorn throw tick tomb torch toxic track train trap
    ugly uncle under undo unfit unit unity until upon upper upset urge usual
    vague valve van vast vault veil vein venom vest vile virus visit voice void vowel
    wail wait wake walk wall warn water weak weird wet whip wild wind witch wolf worm wound wrist
    yard yarn yawn year yeast yell yelp yes yet yield young youth
    zero zip zone zoom
  `),
  // Tier 2: 4 to 6 letters.
  words(`
    abrupt absent access across afraid agency alarms almost always ambush anchor anger animal anyone arrive ashes asleep attack awaken awful
    banner barely barrel basket battle beaten behind below bitter bleak bleed blight blind border bottle bottom branch breath bridge broken bruise bucket bullet burden buried
    cable cellar chains charge choice circle clever closed coffin combat copper corner corpse cotton cough course cracks crater crisis cruel curse
    damage danger daring deadly debris defend demand depths desert device digger dinner direct divide doomed double drift driver during dying
    eager easily eating effect eighth either eleven emerge empire ending energy engine enough entire escape exhale expect expose extra
    fabric facing failed famine farmer father fever fierce figure filthy finger flight follow forest forget fossil fought frozen future
    gather ghosts gloomy glove goblin grasp gravel grisly ground growth grudge guilty gutter
    hammer handle hangar hatch hatred hazard headed hidden hollow horrid horror howled hunger hunted hurry hybrid
    ignite immune impact infect injure injury insane insect inside intact invade iodine island itself
    jacket jagged jargon jersey jigsaw jingle joints jostle jumble jungle junior
    keeper kernel kettle kicked kidney killer kindle knight knives knocks
    ladder lately launch lawyer leader legend lethal letter lights liquid listen little lively living locked lonely lurk
    magnet mammal manage margin marrow marsh meadow member menace middle minute mirror misery missed modern moment morgue mother muscle mutant mutter
    narrow nation nature nausea nearby needle nephew nobody normal notice number
    object obtain occupy ocular office online oppose option orange orphan outlaw output outrun oxygen
    palace panel parade patrol people perish petrol phone pierce pillar pistol plague planet player plunge poison police prison prowl
    quarry quartz quench quiver quota
    rabid racing random ransom rapid rattle reach refuge remain remote rescue resist reveal rifle ritual rocket rotten rubble rumble runner rushed
    saliva savage scared school scrape scream search secret shadow shiver shovel shriek signal silent sinew smash socket sorrow splash spread static strain stream strike sudden surge swamp switch
    target tattoo tendon terror thirst thread threat throat thrown ticket tissue tongue tragic tremor tunnel twelve twitch
    unable uneasy unfair unholy unkind unlock unrest unsafe untold update uproar urgent useful utmost
    vacant valley vanish vermin vessel victim violet violin vision volume voyage
    waking wander warden warmth weapon weary weight whisk wicked window winter wisdom wither wizard wolves wooden worms wounds writhe
    yearly yelled yellow yonder
    zealot zenith zigzag zinc zombie
  `),
  // Tier 3: 6 to 8 letters.
  words(`
    abandon abdomen ability absorb accident ailment airless airport airtight alarming almighty ancient anguish animate anxiety appetite approach archway arrival asphalt assault atrocity avenger awkward
    backbone backward bandage barrier basement bathroom battery bearing believe beneath betrayal bleeding blister blizzard bloodied bloody bombard boundary breached breathe brittle brutally bullets burning butcher
    captive carriage carrion casualty caution cemetery chamber channel chaotic chemical chewing clatter climbing collapse complete concrete confined consume control corridor corrode counter courage cracking crawling creature creeping crooked crumble crushing current cursed
    darkness darkened daylight deadlock deathly decades decayed deceased defiant deliver demonic descend destroy devoured digging disaster disease disgust distant distress disturb dormant doorway downfall dragging drained dreadful drifting drowning
    earthly eclipse eleventh emerges endless endure engulfed enraged entrance epidemic erupted escaping eternal evacuate evidence examine exhibit explode explorer exposed extreme eyeball eyelid
    failing faithful fanatic fatality fearless feeding ferocity feverish fighting filthier flicker flooding footstep forsaken fracture fragment freezing friction frighten furious
    gallery garbage garment gateway gazing generate ghastly ghostly gigantic glacial glimmer glowing gnarled gnawing grabbing graffiti granite grappled gravity greedy grinding gripping growling gruesome guardian guttural
    hallway handcuff haunted headless healing heavily helpless highway hideous history horrible horrific hospital hostile howling hundred hungrily hunting hurried hysteria
    iceberg ignition illness imminent immortal immunity impulse infected infernal inferno inhuman injured innocent insanity insomnia instinct intruder invasion iodine ironclad isolated itching
    jackpot janitor jawbone jealous jittery journal journey joyless jubilant junction juggler
    kennels kerosene keyboard keyhole kidnap killing kindred kinetic kingdom knocking knuckle
    laughter lantern larvae leather leeches lifeless lighting limping lingers lizards location lockdown logical lookout lurking luggage
    machete machine maggots magnetic majority malice massacre maximum measured mechanic medical menacing merciful midnight migrate military missing mistake moaning momentum monster morbid mounted movement murmur muscular mutated mutation mystery
    napkins natural neglect nervous network neutral nightly nocturne nothing nowhere nuclear numbness nuisance nurture
    obscure obsessed obstacle offering officer ominous opening operate opponent opposite organism outbreak outcast outline outsider overcome overhead overrun
    painful panicked paradox paranoid parasite passage patient perilous phantom platform poisoned possess powerful predator pressure previous prisoner problem protect pulsing pursuit puzzled
    qualify quality quantity quarrel quarter quicken quickly quietly quitting quivered quotient
    radiator railing railway rainfall rampage rapidly rattling ravaged ravenous reaching reaction reborn reckless recover reflect released remnant remorse replica repulsed rescued resident restless retreat revenge reversed ribcage rotting rupture ruthless
    savagely scalpel scarred scorched scratch screamed screech secluded seething seizure serpent severed shadows shelter shocked shotgun shrieks shudder sickness silence sinister skeleton skirmish slither smother snarling soldier solitude spectral spitting staring station stealth stomach stranger strangle struggle subway suffer survival survive survivor suspense swallow swarming swollen symptom syringe
    tainted tangled tearing tension terminal terrible terrify thirteen thirsty thunder timeless tortured toxicity tracking tragedy trample transfer trapped trauma treason tremble triggers tunnels twisted tyranny
    ultimate umbrella unarmed unaware unborn unburied undead undergo undying unearth unhappy uniform unknown unleash unlikely unlocked unlucky unnerved unseen unstable upheaval uprising useless utility
    vaccine vampire vanished vehicle vengeful venomous vertical vicious victory vigilant village villain violence violent viscous visible visitor volcano
    waiting wandered warning warrior wasteful watchful weakness weeping whisper whistle wicked widowed windows withered without witness worried wounded wreckage wrestle writhing wrongful
    yearning yelling yielding younger youthful
    zealous zipper zombies zoology
  `),
  // Tier 4: 8 to 10 letters.
  words(`
    abandoned abduction abnormal abolished abrasive absolutely accelerate accomplice accusation adrenaline aggravated aggressive agonizing ambulance amputated anatomical ancestral annihilate antibiotic antidote apocalypse apparition apprentice artificial asphyxiate atmosphere atrocious auditorium avalanche awakening
    background backstreet bacterial banished barbarian barricade basically beheading bewildered biological blackened blackout bleakness blindfold bloodbath bloodshed bloodshot bludgeon bodyguard bombarded boundless brainless brainstorm breakdown breathless brutality buckling burrowing butchered
    calamity captivity carcasses cardboard catacombs cataclysm challenge chemicals cleansing clutching collapsed collision commander companion concealed condemned conductor confusion conquered conscious contagion container convulsing corrosion corrosive corrupted courageous cremation crossroads crumbling cutthroat
    dangerous deafening deathbed deceptive decompose defenders deformity delirious demolition departure desecrate desolation desperate destroyed detention devastated diabolical difficult dimension disappear discharge disfigured disgusting dismember disturbing doomsday downstairs downwards dreadfully drenched dungeons
    earthquake eastbound eliminate embalming emergency encounter endangered endurance enveloped equipment eradicate escalator evacuated everything evolution excavated excessive execution exhausted existence exorcist explosion extinction extraction eyewitness
    factories fascinate fearfully ferocious festering fierceness flammable flashlight flickering floodgates floodlight footsteps forbidden forgotten formation fortified fractured fragments freakish frequency frightened functional furiously
    gangrene generator genetics geography ghoulish gibberish glistening gluttony graveyard grievance grimacing groundless grotesque gruesomely guarantee guillotine gunpowder
    handcuffed harrowing hazardous headstone heartless helicopter hellhound hemisphere hesitation hibernate hideously highlight hopeless horrendous horrified horrifying hospitals hostility humanity humiliated hurricane hypnotic hysterical
    identical illuminate illusions imaginary immediate immobilize impossible impressive imprisoned incinerate incubator infection infectious inflicted ingestion inhabitant injection insidious instantly intestines intoxicate intruders invisible irrational isolation
    jawbreaker jettison jeopardy journalist junkyards justified juxtapose
    keyboards kidnapped knapsack knighthood knockdown knowledge
    labyrinth lacerated landslide laughable leadership lethargic lifeblood lifeless lightning limestone liquidate livestock loathsome loneliness luminous lurching
    machinery maelstrom magnitude malicious malignant malnourish marauding maximized meaningful mechanical memorable menacingly merciless metabolism microscope mindless miraculous miserable misfortune monstrous moonlight mortality mortified mountains multiplied murderous mutilated mysterious
    nauseating necessary necropolis neglected negligent nervously nightfall nightmare nocturnal northbound nosebleed notorious nourished numberless
    obituary obliterate obnoxious obsession obstructed occupants offensive opponents organisms ourselves outbreaks outnumber outrageous outskirts overgrown overpower overthrow overturned oxidation
    paralysis paranoia parasitic passengers patrolling perilously permanent pestilence petrified phenomenon photograph plummeted plundered poisonous pollution possessed powerless practical predators premature preserved procession profound protected pulverize punishing purgatory putrefied
    quagmire qualified quarantine questioned quicksand quivering quotation
    radiation rampaging ransacked ravenously reanimated rebellion reckoning recovered recurring redemption regenerate relentless reluctant remainder repellent repulsive resilient resistance respirator restraint resurrect retaliate revolting revolution rhythmic ricochet rotational
    sabotage sacrificed sanctuary sanitarium savagery scavenger scientist scorching scratched screaming searching sedatives separated shattering shockwave shortness shrieking shuddered sinkhole skeletons slaughter sleepless snapping southbound specimen spiraling splintered squadron squealing squirming stairwell stampede starvation stitching stranglers strategic struggling stumbling submerged subterfuge suffocate sunlight superhuman surrender surrounded survivors suspicious swallowed symptoms syndicate
    technology telephone temporary tentacles terrified terrifying territory threatened threshold throttled thunderous tombstone tormented torrential trafficked transform transmit transplant trapdoor traumatic treachery tremendous triggered turbulence turnstile twentieth twilight
    ultimatum unbearable uncovered undefeated underbelly undergone undertaker underworld uneasiness unearthly unfinished unforeseen unfriendly uninvited universal unleashed unnatural unprepared untreated unwelcome upheavals
    vaccinated vanishing vaporized vengeance ventilator vibration victorious vigilance vindictive violently virulent visibility vocalized volcanic volunteer vulnerable
    warehouse warnings wasteland watchtower weathered werewolves westbound whimpering whirlpool whispering widespread wilderness windswept withdrawn withering witnessed worldwide worthless wrathful wreckages wrongdoing
    xylophone
    yellowish yesterday youngster yourselves
    zealously zigzagging zookeeper
  `),
  // Tier 5: 10 to 13 letters.
  words(`
    abandonment abomination abruptness accelerating accidentally accumulation acknowledge adrenaline advancement aftershocks aggressively agitatedly alphabetical ambulances amputations annihilation announcement antagonistic antibacterial anticipation antiseptics apocalyptic apprehension approaching asphyxiated assassination astonishment asymmetrical atmospheric
    bacteriology battleground bewilderment biochemistry blackmailing bloodcurdling bloodstained bloodsucking bloodthirsty bombardment bottlenecks boundlessly breakthrough breathlessly brokenhearted brutalized
    calculating cannibalism carelessness carnivorous catastrophe cautiousness centrifugal certificate checkpoints chillingly circulation circumference civilization coagulating cobblestones cockroaches combination combustible commemorate compartment complication compression concentrate concussions confinement confrontation congregation consequences conspirators constellation constricting consumption containment contaminated contamination controllable convulsions corporation corruptible countdowns counterattack courageously crematorium crystallized
    dangerously deactivated decapitated deceptively decimation decomposing decomposition deformation degradation dehydration deliberately demolishing demoralized departments desecration desperately desperation destination destruction detachment deteriorated devastating devastation differently disappeared disappearing disastrous disconnected discouraged disembowel disfigurement disinfected disintegrate dislocation dismembered displacement dissolution distinctive distortion distracting disturbance domination dramatically
    earsplitting earthquakes electrically electricity electrified electrocuted elimination embankment emergencies emotionless encountered endangerment enlightened entanglement environment epidemiology eradication everlasting evisceration exaggerated examination excruciating executioner exhaustion existential expectation experiment exploration exponential extermination extinguished extraordinary
    fascinating fearlessness fearmongering ferociously fingerprints firecracker firefighters flabbergasted floodwaters fluctuating fluorescent foolishness foreboding foreshadowed formaldehyde fortification fragmentation frantically freezingly frequencies frightening frighteningly frostbitten frustration fundamental
    generations ghostwriter gladiators glimmering governments gravestones gravitation gravedigger greenhouses grotesquely groundwater guardianship guillotined gunfighters
    habitation hallucinate hallucination handwriting harbingers headquarters heartbreaking heartbroken heartlessly helicopters helplessness hibernation hieroglyph homecoming hopelessness horrendously horrifically hospitality hospitalized hostilities humiliation humanitarian hurricanes hypnotizing hypodermic hypothermia hysterically
    identifying illuminated illumination imagination immediately immobilized immortality immunization impenetrable imperfection impersonating implausible imprisonment inadequately incantation incarcerated incineration incompetence inconceivable incubation indifferent inescapable inevitable infectiously infestation infiltrated inflammation inflammatory inhabitants inheritance injustices inquisition insatiable insecticide insignificant institution instruments insufferable intelligence interrogate interruption intersection intimidating intolerable intoxicated intravenous introduction investigation invincible involuntary invulnerable irradiated irregularity irresistible irreversible
    jackhammers jeopardized journalists judgmental juggernauts juxtaposition
    kaleidoscope kidnappings kindergarten kitchenware knowledgeable knucklebone
    laboratories lamentation landslides liberation liquidation listlessness loathsomely locomotives loudspeaker lumberjacks
    maintenance maleficent malevolence malevolent malfunction malnourished manipulation manslaughter masquerading mausoleums measurement mechanically melancholic memorandum mercilessly metamorphic methodically microscopic misadventure misfortunes mobilization modification monstrosity mountainside multiplying mummification mutilation mysteriously mythological
    narcissistic nauseatingly navigation necessarily necromancer negotiations nervousness neurological neurotoxin nightmares nightmarish nightwalkers nonexistent nourishment
    obliterated obliteration observation obstruction occupational occurrences omnipresent operational opportunity opposition oppressive organization ornamental outlandish outrageously outstanding overcrowded overpowered overwhelmed overwhelming
    pandemonium paramedics paranormal participants pathologist penetrating perforated perpetrator persecution persistence perspiration pestilential petrifying photographer phosphorus physiology poisonously possessions postmortem precipitation predominant preparation presentation preservation proclaimed progression proliferate prosecution protagonist provocation psychologist pulverized punishment purification putrefaction putrescent
    quadrupled qualification quantities quarantined quarterback questionable questioning quickening quintessence
    radioactive radioactivity reanimation reappearance rebellious recognition reconnected reconstruct recuperating redemption refrigerator regenerated regeneration rehabilitate reincarnated reinforcement relentlessly remembrance respiration respiratory responsible resurrected resurrection retaliation retribution revelation revengeful revolutionary roadblocks ruthlessness
    sacrificial sanctuaries sanitization satisfaction scandalized scarecrows scattering screwdriver sedimentary separation shadowless shapeshifter shipwrecked sickeningly significance skateboarding skyscrapers slaughtered sleepwalker sleepwalking somnambulist spectacular speechless splattering splintering spontaneous stethoscope stockpiling strangeness strangling strangulation submerging substitution subterranean suffocating suffocation superhuman supernatural superstition suppression surrendered surrounding surveillance susceptible suspiciously sustenance synchronized
    technicality telekinetic temperature temptations termination terminology terrifying threatening thunderbolt thunderstorm tormentors tourniquets trajectory transaction transcendent transferred transformed transfusion translucent transmission transparent transported traumatized treacherous tremendously troublesome tuberculosis turbulence
    ultrasound ultraviolet unaccustomed unaffected unanswered unavoidable unbelievable unbreakable uncertainty uncivilized unconscious uncontrolled underground undergrowth understanding undertakers undetectable undisturbed unexpected unexplained unforgettable unforgiving unfortunate unidentified uninhabited unmistakable unnaturally unpredictable unrecognized unrelenting unresponsive unspeakable untouchable unwelcoming
    vaccination vaporization ventilation ventriloquist verification vibrations vindication viciousness victimized vigorously violinists visualizing vivisection vocabulary volatility volunteers vulnerable
    warehouses waterlogged watermelons weaponized weatherproof weightless werewolves whereabouts whimpering whispering wilderness windshield withdrawal withstanding woodcutters workstation worshippers worthlessness wretchedness wristwatch
    xenophobia xylophones
    youngsters youthfully
    zealousness zigzagging zoologists zoological
  `),
  // Tier 6: 12 letters and more.
  words(`
    absentminded acceleration accidentally accomplishment accountability accumulating acknowledgment administration adventurousness aerodynamics affectionately aggressiveness alphabetically antagonistic antibacterial anticlimactic apologetically appropriately archaeological archaeologist aristocratic asphyxiating asphyxiation assassination astronomically asymmetrical authentication authoritarian autobiography
    bacteriologist battleground benevolently bewilderingly biochemistry biodegradable bioengineering bioluminescent blacksmithing bloodcurdling bloodthirsty breathtaking breathtakingly brokenhearted bureaucratic
    calligraphic cannibalistic cardiovascular catastrophic catastrophically catastrophes characteristic chemotherapy chronological cinematography circumference circumstances circumstantial circumvented classification claustrophobia claustrophobic commemoration communication comprehensive concentration configuration confrontation confrontational congratulations consciousness consequential conservationist conspiratorial constellation constitutional contamination contemplation contradiction contradictory controversial conversational cooperatively corresponding counterattack counterattacking counterbalance counterintuitive counterproductive counterstrike crystallization cryptographic
    decapitation deceitfulness decomposition decontaminate decontamination dehumanizing dematerialize demonstration demoralizing desensitized deterioration determination devastatingly diabolically differentiation disadvantaged disagreement disappearance disappointment disassociated discombobulated discontinued discouragement disembodiment disembowelment disenchanted disfigurement disheartening disillusioned disinfectant disintegrated disintegration disorganization disorientation disproportionate disqualification dissatisfaction distinguished
    eccentricity electrification electrocution electromagnetic electroshock embarrassment embellishment encyclopedia enlightenment entanglements enthusiastically entrepreneur environmental epidemiologist establishment evangelistic exaggeration excruciatingly experimental experimentation extermination exterminators extinguisher extracurricular extraordinarily extraordinary extraterrestrial
    familiarization firefighters flabbergasted foreshadowing forensically forgetfulness fortifications fortunetelling fossilization fragmentation friendliness frighteningly fundamentally
    gastroenteritis gastrointestinal generalization genealogical gesticulating ghostwriting glorification grandfathers grandiloquent granddaughter gravitational groundbreaking groundskeeper guardianship
    hallucination hallucinations hallucinogenic handkerchief haphazardness headquarters heartbreaking heartlessness helplessness hieroglyphics hippopotamus hospitalization housekeeping humanitarian hydroelectric hyperactivity hypersensitive hyperventilate hyperventilating hypochondriac hypothetical hypothetically
    identification idiosyncratic illustrations imaginatively immeasurable immortalized immunological impenetrable imperceptible impersonation implementation impossibility impressionable inappropriate incandescent incapacitated incomprehensible inconceivable inconsiderate incorruptible indefatigable independence indescribable indestructible indistinguishable individuality industrialization inexplicable inexplicably infectiousness infiltration inflammation inhospitable insignificant institutionalized instrumental insubordinate insubordination insufficient insurmountable intellectual intelligence intercontinental interdependent interference intermittently international interrogation interruptions intersections interventions intimidation intravenously investigation investigators invisibility invulnerability irrationality irreplaceable irreproachable irresponsible irreversible irreversibly
    journalistic jurisdiction justification juxtaposition juxtapositions
    kaleidoscope kaleidoscopic kindergarten kindheartedness knowledgeable knowledgeably
    lamentations lexicographer lighthearted lightheadedness longitudinal
    maladjustment malfunctioning malnourishment malnutrition manifestation manufacturing materialistic mathematician meteorological methodological metamorphosis microbiologist microorganism microorganisms mischievously misinterpreted misrepresented mispronunciation mountaineering multicellular multidimensional multiplication mummification mysteriousness
    narrowminded nearsightedness necessitated neurological neurosurgeon neurotransmitter nightmarishly nitroglycerin nonchalantly noncombustible nonconformist nonjudgmental notification notwithstanding
    objectionable obliterating obliteration observational occasionally omnipresence onomatopoeia ophthalmologist opportunistic orchestration organizational ornithologist overambitious overcompensate overconfidence overconfident overpopulation overprotective oversensitive overwhelming overwhelmingly
    parallelogram paramilitary paraphernalia parapsychology participation penitentiary perpendicular perpetuation personification perturbations pharmaceutical philanthropist philosophical phosphorescent photosynthesis physiological physiotherapist phytoplankton pneumatically postapocalyptic practitioner precipitation predetermined predictability preoccupation preposterous procrastination professionalism prognostication proportionally psychoanalysis psychological psychologically pyrotechnics
    quadrilateral qualification qualifications quarantining quarrelsomely quartermaster questionable questionnaire quintessential quintuplicate
    radioactivity reappearance recalculating reconciliation reconnaissance reconstruction recrimination refrigeration regurgitation rehabilitation reincarnation reinforcements reinvigorated representation resourcefulness respectability resuscitated resuscitation retrospective reverberation revolutionary rhinoceroses rhythmically rollercoaster ruthlessness
    sanctimonious schoolteacher screenwriting sedimentation segmentation seismological semiconductor sensationalism sentimentality shapeshifting shortsighted simultaneous simultaneously skateboarding sleepwalking sledgehammer slaughterhouse snowboarding somnambulist sophisticated sophistication specialization spectacularly spinechilling spontaneously squeamishness standardization steppingstone strangulation subconscious subconsciously subterranean superficially superintendent supernatural supernaturally superstitious surveillance susceptibility swashbuckling symmetrically synchronization systematically
    technological telecommunications telepathically temperamental thermodynamics thermometers thoroughness thoughtlessly threateningly thunderstorms thunderstruck totalitarian trailblazing transatlantic transcendental transcontinental transcription transfiguration transformation transformations transgression transmissions transparency transportation traumatization treacherously triumphantly troublemaker troubleshooting troublesomely tyrannosaurus
    unacceptable unapproachable unbelievable unbelievably uncertainties unchallenged uncomfortable uncompromising unconditional unconsciousness unconstitutional uncontaminated uncontrollable uncontrollably unconventional underachiever underdeveloped underestimate underestimated undernourished understanding understatement undetectable unenthusiastic unfathomable unforgettable unfortunately unidentifiable unimaginable uninterrupted unmistakably unprecedented unpredictability unpredictable unquestionable unrecognizable unsatisfactory unscrupulous unsuspecting unsustainable unwillingness
    vaccinations valedictorian vegetarianism venomousness ventriloquism ventriloquist veterinarian vicissitudes vindictiveness visualization vocabularies vociferously volcanically volunteering vulnerability
    waterlogging weatherproofed weightlessness wholehearted wholeheartedly withstanding worthlessness wrongfulness
    xylophonists
    yellowhammers youthfulness
    zoogeography
  `),
];

/** What raises the shield against The Conductor's lamp: long words of three syllables, with nearly every first letter. */
export const THREE_SYLLABLES: readonly string[] = words(`
    adventure afternoon ambulance apartment appearance assistance attendance
    barricade basketball battlefield blackberry bodyguard boomerang butterfly
    catacombs commander companion container crocodile cucumber customer
    dangerous december defender detective determine disaster discover
    elephant eleventh encounter endurance envelope exercise
    fantastic festival fisherman forbidden forgotten furniture
    gardening gathering generous grandfather grandmother guarantee
    handkerchief handwriting harvester hospital hurricane
    important industry injection instrument introduce invasion
    jamboree jellyfish journalist
    kangaroo kerosene kidnapping kilogram
    lavender leadership lemonade limousine location
    magazine magician mechanic messenger microphone microscope
    narrator newspaper nightingale november
    objection opponent orchestra otherwise overcoat overnight
    parachute passenger photograph porcupine professor protection
    quarantine quarterback questioning quicksilver
    raspberry reception recorder remember resistance restaurant
    saxophone september signature skeleton strawberry submarine survival
    telephone telescope thunderstorm together tomorrow transistor
    umbrella uncommon underground understand universe
    vacation vagabond valentine ventilate volunteer
    waterfall waterproof whispering wilderness wonderful
    xylophone
    yesterday
    zeppelin zigzagging
`);

/** What The Conductor announces. Four sections each, typed without the spaces. */
export const SENTENCES: readonly (readonly [string, string, string, string])[] = [
  ['mind the gap between', 'the last train home', 'and the open mouth', 'of the dark tunnel'],
  ['please stand behind', 'the yellow line until', 'every passenger has', 'stopped breathing'],
  ['this train does not', 'stop at any station', 'where people are', 'still alive'],
  ['all tickets must', 'be shown to me', 'before the doors', 'close forever'],
  ['keep your arms', 'and your legs', 'inside the carriage', 'or lose them'],
  ['do not leave', 'your loved ones', 'unattended on', 'the platform'],
  ['lost property is', 'kept in the dark', 'until somebody', 'comes to claim it'],
  ['nobody leaves', 'without a ticket', 'from the other side', 'of the grave'],
  ['welcome aboard', 'the final service', 'calling at nowhere', 'and never again'],
  ['every seat is', 'reserved for those', 'who have missed', 'the last way out'],
  ['change here for', 'the night line', 'and remember to', 'hold your breath'],
  ['good evening and', 'thank you for', 'spending the end', 'of the world with us'],
  ['reports of screams', 'below the platform', 'are being ignored', 'by everyone'],
  ['underground there', 'is no daylight', 'just the lamp', 'and my shadow'],
  ['if you see', 'something strange', 'do not wake', 'the other passengers'],
  ['hear the rails sing', 'beneath your feet', 'when the dead', 'come home'],
  ['just one more stop', 'until the end', 'of everything', 'you know'],
  ['step away from', 'the closing doors', 'or leave your', 'fingers with me'],
];
