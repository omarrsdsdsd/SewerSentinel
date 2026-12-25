/*
  SewerSentinel | ESP32 Arduino | dry educational model only
  Wokwi: paste into sketch.ino. See diagram.json and libraries.txt.
  Bench: configure Wi-Fi privately. Never publish passwords.
  The public test broker provides no access control. Use a free, unloaded
  servo as a visual prop only. Never attach real drainage equipment.
*/
#include <WiFi.h>
#include <PubSubClient.h>
#include <ESP32Servo.h>
#include <DHTesp.h>
#include <esp_system.h>
#include <freertos/FreeRTOS.h>
#include <freertos/queue.h>
#include <freertos/event_groups.h>

const char* SSID = "Wokwi-GUEST";
const char* PASSWORD = "";
#define TOPIC "iot902453/ss-7f36b084dc89"
const char* CMD = TOPIC "/cmd";
const char* STATE = TOPIC "/state";
const int TRIG_A=18, ECHO_A=19, TRIG_B=26, ECHO_B=27;
const int FLOW=34, RAIN=35, RH_PIN=4, SERVO_PIN=25, ALARM_PIN=23;
const int PACKET_BYTES=256;
WiFiClient transport;
PubSubClient broker(transport);
DHTesp dht;
Servo bypass;
QueueHandle_t reports, commands;
EventGroupHandle_t links;
const EventBits_t ONLINE=1, CUT=2;
int hits=0, humidity=-1;
bool highLevel=false;
char mode='A';
uint32_t commandStart=0, lastSample=0, lastHumidity=0;
bool firstSample=true;
const char* booleanText(bool flag){ return flag?"true":"false"; }

// MQTT callback runs on the network task. Only the latest valid order matters.
void onCommand(char* topic, byte* body, unsigned int length){
  if(strcmp(topic,CMD)!=0)return;
  char m=0;
  if(length==4 && memcmp(body,"AUTO",4)==0)m='A';
  if(length==4 && memcmp(body,"OPEN",4)==0)m='O';
  if(length==5 && memcmp(body,"CLOSE",5)==0)m='C';
  if(m)xQueueOverwrite(commands,&m);
}
void offline(){
  xEventGroupClearBits(links,ONLINE);
  xQueueReset(commands);
  if(broker.connected())broker.disconnect();
  transport.stop();
}
// Keep DNS, TCP and broker retries off the one-second control loop.
void networkTask(void*){
  char id[24], packet[PACKET_BYTES];
  snprintf(id,sizeof(id),"sewer-%08lx",(unsigned long)esp_random());
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  broker.setServer("test.mosquitto.org",1883);
  broker.setCallback(onCommand);
  broker.setSocketTimeout(3);
  broker.setKeepAlive(12);
  broker.setBufferSize(512);
  bool start=true;
  uint32_t wifiTry=0, mqttTry=0;
  for(;;){
    uint32_t now=millis();
    if(xEventGroupGetBits(links)&CUT){
      offline();WiFi.disconnect();start=true;
      while(xEventGroupGetBits(links)&CUT)vTaskDelay(pdMS_TO_TICKS(100));
    }else if(WiFi.status()!=WL_CONNECTED){
      if(xEventGroupGetBits(links)&ONLINE)offline();
      if(start||now-wifiTry>=10000){
        WiFi.begin(SSID,PASSWORD);start=false;wifiTry=now;
      }
    }else if(!broker.connected()){
      if(xEventGroupGetBits(links)&ONLINE)offline();
      if(!mqttTry||now-mqttTry>=4000){
        mqttTry=now;
        if(broker.connect(id)){
          if(broker.subscribe(CMD,0))xEventGroupSetBits(links,ONLINE);
          else offline();
        }
      }
    }else if(!broker.loop())offline();
    else if(xQueueReceive(reports,packet,0)==pdPASS){
      if(!broker.publish(STATE,packet,false))offline();
    }
    vTaskDelay(pdMS_TO_TICKS(20));
  }
}

// 100 cm reference from probe to floor. Timeout or out-of-range = invalid.
// Use a separate voltage divider on EACH physical Echo line.
int readLevel(int trigger,int echo){
  digitalWrite(trigger,LOW);delayMicroseconds(3);
  digitalWrite(trigger,HIGH);delayMicroseconds(10);digitalWrite(trigger,LOW);
  unsigned long us=pulseIn(echo,HIGH,26000);
  int cm=(us+29)/58;
  return (us==0||cm<2||cm>100)?-1:100-cm;
}
int readIndex(int pin){
  long sum=0;
  for(int i=0;i<8;i++)sum+=analogRead(pin);
  return (sum*100+16380)/32760; // average 8 x 12-bit ADC samples, round
}
void sample(uint32_t now){
  int u=readLevel(TRIG_A,ECHO_A);
  delay(65); // separate the two acoustic bursts
  int d=readLevel(TRIG_B,ECHO_B);
  int q=readIndex(FLOW),r=readIndex(RAIN);
  if(firstSample||now-lastHumidity>=2500){
    lastHumidity=now;
    float rh=dht.getHumidity();
    humidity=(!isnan(rh)&&rh>=0&&rh<=100)?(int)roundf(rh):-1;
  }
  EventBits_t bits=xEventGroupGetBits(links);
  bool online=(bits&ONLINE)&&!(bits&CUT);
  bool fault=u<0||d<0;
  char requested;
  if(xQueueReceive(commands,&requested,0)==pdPASS){
    mode=requested;commandStart=now;
  }
  if(!online||fault||now-commandStart>=15000)mode='A';
  bool candidate=!fault && u>=60 && u-d>=20 && q<=30;
  if(!candidate)hits=0;else if(hits<3)hits++;
  if(!fault){
    if(u>=85)highLevel=true;
    if(u<=65)highLevel=false;
  }
  bool block=hits==3;
  const char* status=fault?"FAULT":block?"BLOCKAGE":candidate?"CHECK":
    (r>=40&&q>30&&u>=45)?"RAIN":u>=60?"WATCH":"NORMAL";
  bool gate=!fault&&(highLevel||mode=='O'||(mode=='A'&&block));
  bool alarm=fault||highLevel||block;
  bypass.write(gate?90:0); digitalWrite(ALARM_PIN,alarm?HIGH:LOW);
  char packet[PACKET_BYTES]={};
  snprintf(packet,sizeof(packet),
    "{\"u\":%d,\"d\":%d,\"q\":%d,\"r\":%d,\"h\":%d,\"status\":\"%s\",\"hits\":%d,"
    "\"mode\":\"%s\",\"high\":%s,\"gate\":%s,\"led\":%s,\"overflow\":%s}",
    u,d,q,r,humidity,status,hits,mode=='A'?"AUTO":mode=='O'?"OPEN":"CLOSE",
    booleanText(highLevel&&!fault),booleanText(gate),booleanText(alarm),booleanText(!fault&&u>=95));
  Serial.printf("%s %s\n",online?"MQTT":"EDGE",packet);
  xQueueOverwrite(reports,packet); // latest state only, no stale backlog
}
void setup(){
  Serial.begin(115200);
  pinMode(TRIG_A,OUTPUT);pinMode(TRIG_B,OUTPUT);
  pinMode(ECHO_A,INPUT);pinMode(ECHO_B,INPUT);pinMode(ALARM_PIN,OUTPUT);
  analogReadResolution(12);
  dht.setup(RH_PIN,DHTesp::DHT22);
  bypass.setPeriodHertz(50);bypass.attach(SERVO_PIN,500,2400);bypass.write(0);
  reports=xQueueCreate(1,PACKET_BYTES);commands=xQueueCreate(1,sizeof(char));
  links=xEventGroupCreate();
  if(!reports||!commands||!links){Serial.println("Allocation error");while(true)delay(1000);}
  xTaskCreate(networkTask,"mqtt",8192,nullptr,1,nullptr);
  Serial.println("Serial x: cut Wi-Fi | c: reconnect");
}
void loop(){
  while(Serial.available()){
    int ch=Serial.read();
    if(ch=='x'){xEventGroupSetBits(links,CUT);mode='A';}
    if(ch=='c')xEventGroupClearBits(links,CUT);
  }
  uint32_t now=millis();
  if(firstSample||now-lastSample>=1000){
    lastSample=now;sample(now);firstSample=false;
  }
  delay(5);
}
