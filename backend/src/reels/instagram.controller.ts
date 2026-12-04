import { Controller, Get, Header, Post } from "@nestjs/common";
import { InstagramBrowserService } from "./instagram-browser.service";

@Controller("instagram")
export class InstagramController {
  constructor(private readonly browser: InstagramBrowserService) {}
  @Get("status")
  @Header("Cache-Control", "no-store")
  status() { return this.browser.status(); }
  @Post("connect")
  connect() { return this.browser.connect(); }
  @Post("finish")
  finish() { return this.browser.finish(); }
}
